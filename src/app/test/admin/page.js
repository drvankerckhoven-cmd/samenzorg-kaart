'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { supabase } from '../../supabase';

export default function TestAdminPage() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [activeTab, setActiveTab] = useState('dubbels'); // 'dubbels' | 'alle' | 'geocoden'
  const [filterText, setFilterText] = useState('');

  // Geocoding status
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geoProgress, setGeoProgress] = useState({ done: 0, total: 0, found: 0, failed: 0 });
  const [stopGeo, setStopGeo] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    const { error } = await supabase.auth.signInWithPassword({
      email: loginEmail,
      password: loginPassword,
    });
    if (error) setLoginError('Ongeldig e-mailadres of wachtwoord.');
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    let allRows = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from('waypoints_test_import')
        .select('*')
        .range(from, from + step - 1);

      if (error) {
        setMessage(`Fout bij ophalen: ${error.message}`);
        setLoading(false);
        return;
      }
      if (!data || data.length === 0) break;
      allRows = allRows.concat(data);
      if (data.length < step) break;
      from += step;
    }

    setRows(allRows);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (session) fetchAll();
  }, [session, fetchAll]);

  const handleDelete = async (id, naam) => {
    if (!confirm(`Weet je zeker dat je "${naam}" (ID: ${id}) wilt verwijderen?`)) return;
    const { error } = await supabase
      .from('waypoints_test_import')
      .delete()
      .eq('id', id);

    if (error) {
      setMessage(`Verwijderen mislukt: ${error.message}`);
    } else {
      setRows((prev) => prev.filter((r) => r.id !== id));
      setMessage(`"${naam}" verwijderd.`);
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    const { error } = await supabase
      .from('waypoints_test_import')
      .update({ status: newStatus })
      .eq('id', id);

    if (error) {
      setMessage(`Status aanpassen mislukt: ${error.message}`);
    } else {
      setRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: newStatus } : r))
      );
    }
  };

  // Groepeer dubbele rijen op genormaliseerde naam
  const duplicateGroups = useMemo(() => {
    const map = {};
    rows.forEach((row) => {
      const key = (row.naam || '').trim().toLowerCase();
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(row);
    });
    return Object.entries(map)
      .filter(([, group]) => group.length > 1)
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const missingCoordsRows = useMemo(
    () => rows.filter((r) => r.latitude === null || r.longitude === null),
    [rows]
  );

  // Batch geocoding via OpenStreetMap Nominatim (max 1 verzoek per ~1.1 sec)
  const startGeocoding = async (limit = 50) => {
    const targets = missingCoordsRows.slice(0, limit);
    if (targets.length === 0) return;

    setIsGeocoding(true);
    setStopGeo(false);
    setGeoProgress({ done: 0, total: targets.length, found: 0, failed: 0 });

    let found = 0;
    let failed = 0;

    for (let i = 0; i < targets.length; i++) {
      if (stopGeo) break;
      const row = targets[i];
      const parts = [row.straat_nummer, row.postcode, row.dorp, row.land || 'Belgium'].filter(Boolean);
      const query = parts.join(', ');

      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`
        );
        const json = await res.json();

        if (json && json.length > 0) {
          const lat = parseFloat(json[0].lat);
          const lon = parseFloat(json[0].lon);
          const isExact = Boolean(row.straat_nummer && row.straat_nummer.trim() !== '');

          const { error } = await supabase
            .from('waypoints_test_import')
            .update({ latitude: lat, longitude: lon, is_exact: isExact })
            .eq('id', row.id);

          if (!error) {
            found++;
            setRows((prev) =>
              prev.map((r) =>
                r.id === row.id ? { ...r, latitude: lat, longitude: lon, is_exact: isExact } : r
              )
            );
          } else {
            failed++;
          }
        } else {
          failed++;
        }
      } catch {
        failed++;
      }

      setGeoProgress({ done: i + 1, total: targets.length, found, failed });
      // Respecteer de rate limit van Nominatim (1 request/sec)
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }

    setIsGeocoding(false);
  };

  if (authLoading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        Toegang controleren...
      </main>
    );
  }

  if (!session) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50">
        <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow border border-slate-200">
          <h1 className="text-xl font-bold text-slate-900 mb-3">
            Beheer Testdatabase
          </h1>
          <form onSubmit={handleLogin} className="flex flex-col gap-3">
            <input
              type="email"
              required
              placeholder="E-mail"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full p-2 text-sm border border-slate-300 rounded"
            />
            <input
              type="password"
              required
              placeholder="Wachtwoord"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full p-2 text-sm border border-slate-300 rounded"
            />
            {loginError && <p className="text-sm text-red-600">{loginError}</p>}
            <button
              type="submit"
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 rounded"
            >
              Inloggen
            </button>
          </form>
        </div>
      </main>
    );
  }

  const filteredAll = rows.filter((r) => {
    if (!filterText) return true;
    const q = filterText.toLowerCase();
    return (
      (r.naam || '').toLowerCase().includes(q) ||
      (r.dorp || '').toLowerCase().includes(q) ||
      (r.email || '').toLowerCase().includes(q) ||
      (r.beroep || '').toLowerCase().includes(q)
    );
  });

  return (
    <main className="min-h-screen p-4 md:p-8 bg-slate-50 text-slate-800">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Beheer waypoints_test_import
            </h1>
            <p className="text-sm text-slate-600">
              Totaal: <strong>{rows.length}</strong> rijen | Dubbele namen:{' '}
              <strong>{duplicateGroups.length}</strong> groepen | Zonder coördinaten:{' '}
              <strong>{missingCoordsRows.length}</strong>
            </p>
          </div>
          <a
            href="/test"
            className="text-sm px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 font-medium"
          >
            ← Terug naar testkaart
          </a>
        </div>

        {message && (
          <div className="mb-4 p-3 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
            {message}
          </div>
        )}

        <div className="flex gap-2 mb-6 border-b border-slate-200 pb-2">
          <button
            onClick={() => setActiveTab('dubbels')}
            className={`px-4 py-2 rounded text-sm font-semibold ${
              activeTab === 'dubbels'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700'
            }`}
          >
            Dubbels ({duplicateGroups.length})
          </button>
          <button
            onClick={() => setActiveTab('geocoden')}
            className={`px-4 py-2 rounded text-sm font-semibold ${
              activeTab === 'geocoden'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700'
            }`}
          >
            Coördinaten ophalen ({missingCoordsRows.length})
          </button>
          <button
            onClick={() => setActiveTab('alle')}
            className={`px-4 py-2 rounded text-sm font-semibold ${
              activeTab === 'alle'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700'
            }`}
          >
            Alle rijen ({rows.length})
          </button>
        </div>

        {loading ? (
          <p className="text-slate-500">Gegevens laden...</p>
        ) : activeTab === 'dubbels' ? (
          <div className="space-y-4">
            {duplicateGroups.length === 0 ? (
              <p className="p-4 bg-white rounded border border-slate-200 text-slate-600">
                Geen exacte dubbele namen gevonden.
              </p>
            ) : (
              duplicateGroups.map(([key, group]) => (
                <div
                  key={key}
                  className="bg-white rounded-lg border border-amber-200 shadow-sm p-4"
                >
                  <h2 className="font-bold text-slate-900 mb-3">
                    {group[0].naam} ({group.length}x)
                  </h2>
                  <div className="space-y-2">
                    {group.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-slate-50 border border-slate-200 text-sm"
                      >
                        <div>
                          <span className="font-mono text-xs text-slate-500 mr-2">
                            #{r.id}
                          </span>
                          <span>
                            {[r.straat_nummer, r.postcode, r.dorp].filter(Boolean).join(', ') || 'Geen adres'}
                          </span>
                          {r.email && <span className="text-slate-500 ml-2">({r.email})</span>}
                          {r.beroep && <span className="ml-2 text-xs bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded">{r.beroep}</span>}
                        </div>
                        <button
                          onClick={() => handleDelete(r.id, r.naam)}
                          className="text-xs px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold"
                        >
                          Verwijder
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : activeTab === 'geocoden' ? (
          <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900 mb-2">
              Coördinaten automatisch invullen (OpenStreetMap)
            </h2>
            <p className="text-sm text-slate-600 mb-4">
              Er zijn nog <strong>{missingCoordsRows.length}</strong> rijen zonder latitude/longitude.
              Omdat OpenStreetMap max. 1 aanvraag per seconde toelaat, raden we aan dit in reeksen te doen (bijv. 50 per keer, dat duurt ca. 1 minuut).
            </p>
            <div className="flex flex-wrap gap-3 mb-4">
              <button
                disabled={isGeocoding || missingCoordsRows.length === 0}
                onClick={() => startGeocoding(50)}
                className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold text-sm"
              >
                Start reeks van 50
              </button>
              <button
                disabled={isGeocoding || missingCoordsRows.length === 0}
                onClick={() => startGeocoding(250)}
                className="px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white font-semibold text-sm"
              >
                Start reeks van 250
              </button>
              {isGeocoding && (
                <button
                  onClick={() => setStopGeo(true)}
                  className="px-4 py-2 rounded bg-red-600 hover:bg-red-700 text-white font-semibold text-sm"
                >
                  Stoppen
                </button>
              )}
            </div>
            {(isGeocoding || geoProgress.total > 0) && (
              <div className="p-3 rounded bg-slate-50 border border-slate-200 text-sm">
                Voortgang: <strong>{geoProgress.done} / {geoProgress.total}</strong> |
                Gevonden: <strong className="text-emerald-700">{geoProgress.found}</strong> |
                Niet gevonden: <strong className="text-amber-700">{geoProgress.failed}</strong>
              </div>
            )}
          </div>
        ) : (
          <div>
            <input
              type="text"
              placeholder="Filter op naam, dorp, e-mail, beroep..."
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              className="w-full mb-4 p-2 text-sm border border-slate-300 rounded bg-white"
            />
            <div className="space-y-2">
              {filteredAll.slice(0, 200).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 bg-white rounded border border-slate-200 text-sm"
                >
                  <div>
                    <strong className="text-slate-900">{r.naam}</strong>
                    <span className="text-slate-500 ml-2">
                      {[r.postcode, r.dorp].filter(Boolean).join(' ')}
                    </span>
                    {r.latitude !== null && (
                      <span className="ml-2 text-xs text-emerald-700">✓ op kaart</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={r.status || ''}
                      onChange={(e) => handleStatusChange(r.id, e.target.value)}
                      className="text-xs border border-slate-300 rounded px-2 py-1 bg-white"
                    >
                      <option value="">(geen)</option>
                      <option value="approved">approved</option>
                      <option value="pending">pending</option>
                    </select>
                    <button
                      onClick={() => handleDelete(r.id, r.naam)}
                      className="text-xs px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold"
                    >
                      Verwijder
                    </button>
                  </div>
                </div>
              ))}
              {filteredAll.length > 200 && (
                <p className="text-xs text-slate-500 pt-2">
                  Eerste 200 van {filteredAll.length} resultaten getoond. Gebruik de filter om te verfijnen.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
