'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { supabase } from '../../supabase';

function normaliseerTekst(str) {
  if (!str) return '';
  return str.toString().toLowerCase().trim().replace(/\s+/g, ' ');
}

function normaliseerWebsite(url) {
  if (!url) return '';
  return url
    .toString()
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

function combineerWaarden(valA, valB) {
  const a = (valA || '').toString().trim();
  const b = (valB || '').toString().trim();
  if (!a) return b;
  if (!b) return a;
  if (a.toLowerCase() === b.toLowerCase()) return a;

  const delen = new Set(
    [...a.split(/[,|;]/), ...b.split(/[,|;]/)]
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return Array.from(delen).join(', ');
}

const VELDEN = [
  { key: 'naam', label: 'Naam' },
  { key: 'straat_nummer', label: 'Straat + nr' },
  { key: 'postcode', label: 'Postcode' },
  { key: 'dorp', label: 'Dorp / Stad' },
  { key: 'land', label: 'Land' },
  { key: 'telefoon', label: 'Telefoon' },
  { key: 'email', label: 'E-mailadres' },
  { key: 'website', label: 'Website' },
  { key: 'beroep', label: 'Beroep / Domeinen' },
];

export default function TestAdminPage() {
  const [session, setSession] = useState(null);
  const [authLaden, setAuthLaden] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginWachtwoord, setLoginWachtwoord] = useState('');
  const [loginFout, setLoginFout] = useState(null);
  const [loginBezig, setLoginBezig] = useState(false);

  const [rijen, setRijen] = useState([]);
  const [genegeerd, setGenegeerd] = useState([]);
  const [loading, setLoading] = useState(true);
  const [melding, setMelding] = useState(null);
  const [activeTab, setActiveTab] = useState('dubbels'); // 'dubbels' | 'geocoden' | 'alle'
  const [filterText, setFilterText] = useState('');
  const [onlyMissingCoords, setOnlyMissingCoords] = useState(false);
  
  // Deduplicatie state
  const [actiefPaar, setActiefPaar] = useState(null);
  const [keuzes, setKeuzes] = useState({});
  const [bezig, setBezig] = useState(false);

  // Geocoding state
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geoProgress, setGeoProgress] = useState({ done: 0, total: 0, found: 0, failed: 0 });
  const stopGeoRef = useRef(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLaden(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginFout(null);
    setLoginBezig(true);

    const { error } = await supabase.auth.signInWithPassword({
      email: loginEmail.trim(),
      password: loginWachtwoord,
    });

    if (error) {
      setLoginFout('Ongeldig e-mailadres of wachtwoord.');
    }
    setLoginBezig(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setRijen([]);
    setGenegeerd([]);
    setActiefPaar(null);
  };

  // Haalt ALLE rijen op in blokken van 1.000 (omzeilt de Supabase limiet)
  const laadGegevens = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setMelding(null);

    let allRows = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from('waypoints_test_import')
        .select('*')
        .order('id', { ascending: true })
        .range(from, from + step - 1);

      if (error) {
        setMelding({ type: 'fout', tekst: `Fout bij laden: ${error.message}` });
        setLoading(false);
        return;
      }

      if (!data || data.length === 0) break;
      allRows = allRows.concat(data);
      if (data.length < step) break;
      from += step;
    }

    setRijen(allRows);

    const resGenegeerd = await supabase
      .from('genegeerde_dubbelen')
      .select('id_1, id_2');

    if (!resGenegeerd.error && resGenegeerd.data) {
      setGenegeerd(resGenegeerd.data);
    }

    setLoading(false);
  }, [session]);

  useEffect(() => {
    if (session) {
      laadGegevens();
    }
  }, [session, laadGegevens]);

  // Zoek automatisch naar mogelijke dubbele paren
  const dubbeleParen = useMemo(() => {
    const genegeerdeSet = new Set(
      genegeerd.map((g) => {
        const [a, b] = [g.id_1, g.id_2].sort((x, y) => x - y);
        return `${a}_${b}`;
      })
    );

    const gevonden = new Map();

    const voegPaarToe = (a, b, reden) => {
      const [minId, maxId] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
      const key = `${minId}_${maxId}`;
      if (genegeerdeSet.has(key)) return;

      if (!gevonden.has(key)) {
        const itemA = a.id < b.id ? a : b;
        const itemB = a.id < b.id ? b : a;
        gevonden.set(key, { key, a: itemA, b: itemB, redenen: [reden] });
      } else {
        const bestaand = gevonden.get(key);
        if (!bestaand.redenen.includes(reden)) {
          bestaand.redenen.push(reden);
        }
      }
    };

    const perEmail = {};
    const perWebsite = {};
    const perNaam = {};

    for (const r of rijen) {
      const email = normaliseerTekst(r.email);
      if (email) {
        if (!perEmail[email]) perEmail[email] = [];
        perEmail[email].push(r);
      }
      const web = normaliseerWebsite(r.website);
      if (web) {
        if (!perWebsite[web]) perWebsite[web] = [];
        perWebsite[web].push(r);
      }
      const naam = normaliseerTekst(r.naam);
      if (naam) {
        if (!perNaam[naam]) perNaam[naam] = [];
        perNaam[naam].push(r);
      }
    }

    const verwerkGroepen = (groepen, reden) => {
      Object.values(groepen).forEach((lijst) => {
        if (lijst.length < 2) return;
        for (let i = 0; i < lijst.length; i++) {
          for (let j = i + 1; j < lijst.length; j++) {
            voegPaarToe(lijst[i], lijst[j], reden);
          }
        }
      });
    };

    verwerkGroepen(perEmail, 'Zelfde e-mailadres');
    verwerkGroepen(perWebsite, 'Zelfde website');
    verwerkGroepen(perNaam, 'Identieke naam');

    return Array.from(gevonden.values());
  }, [rijen, genegeerd]);

  const missingCoordsRows = useMemo(
    () => rijen.filter((r) => r.latitude === null || r.longitude === null || r.latitude === '' || r.longitude === ''),
    [rijen]
  );

  const openSamenvoegen = (paar) => {
    const initieleKeuzes = {};
    VELDEN.forEach(({ key }) => {
      if (key === 'beroep') {
        initieleKeuzes[key] = 'samenvoegen';
      } else if (!paar.a[key] && paar.b[key]) {
        initieleKeuzes[key] = 'b';
      } else {
        initieleKeuzes[key] = 'a';
      }
    });
    setKeuzes(initieleKeuzes);
    setActiefPaar(paar);
    setMelding(null);
  };

  const negeerPaar = async (paar) => {
    setBezig(true);
    const { error } = await supabase
      .from('genegeerde_dubbelen')
      .insert([{ id_1: paar.a.id, id_2: paar.b.id }]);

    if (error) {
      setMelding({ type: 'fout', tekst: `Kon niet opslaan: ${error.message}` });
    } else {
      setGenegeerd((prev) => [...prev, { id_1: paar.a.id, id_2: paar.b.id }]);
      setMelding({ type: 'succes', tekst: `"${paar.a.naam}" en "${paar.b.naam}" gemarkeerd als geen dubbele.` });
    }
    setBezig(false);
  };

  const voegSamen = async () => {
    if (!actiefPaar) return;
    setBezig(true);

    const nieuwRecord = {};
    VELDEN.forEach(({ key }) => {
      const keuze = keuzes[key];
      if (keuze === 'a') nieuwRecord[key] = actiefPaar.a[key] || null;
      else if (keuze === 'b') nieuwRecord[key] = actiefPaar.b[key] || null;
      else nieuwRecord[key] = combineerWaarden(actiefPaar.a[key], actiefPaar.b[key]) || null;
    });

    const { error: errUpdate } = await supabase
      .from('waypoints_test_import')
      .update(nieuwRecord)
      .eq('id', actiefPaar.a.id);

    if (errUpdate) {
      setMelding({ type: 'fout', tekst: `Fout bij bijwerken: ${errUpdate.message}` });
      setBezig(false);
      return;
    }

    const { error: errDelete } = await supabase
      .from('waypoints_test_import')
      .delete()
      .eq('id', actiefPaar.b.id);

    if (errDelete) {
      setMelding({ type: 'fout', tekst: `Bijgewerkt, maar fout bij verwijderen duplicaat: ${errDelete.message}` });
      setBezig(false);
      return;
    }

    setRijen((prev) =>
      prev
        .filter((r) => r.id !== actiefPaar.b.id)
        .map((r) => (r.id === actiefPaar.a.id ? { ...r, ...nieuwRecord } : r))
    );
    setMelding({ type: 'succes', tekst: `Samengevoegd tot één record: "${nieuwRecord.naam}".` });
    setActiefPaar(null);
    setBezig(false);
  };

  const handleDelete = async (id, naam) => {
    if (!confirm(`Weet je zeker dat je "${naam}" (ID: ${id}) wilt verwijderen?`)) return;
    const { error } = await supabase
      .from('waypoints_test_import')
      .delete()
      .eq('id', id);

    if (error) {
      setMelding({ type: 'fout', tekst: `Verwijderen mislukt: ${error.message}` });
    } else {
      setRijen((prev) => prev.filter((r) => r.id !== id));
      setMelding({ type: 'succes', tekst: `"${naam}" verwijderd.` });
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    const { error } = await supabase
      .from('waypoints_test_import')
      .update({ status: newStatus })
      .eq('id', id);

    if (error) {
      setMelding({ type: 'fout', tekst: `Status aanpassen mislukt: ${error.message}` });
    } else {
      setRijen((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: newStatus } : r))
      );
    }
  };

  // Batch geocoding via OpenStreetMap Nominatim (max 1 verzoek per ~1.1 sec)
  const startGeocoding = async (limit = 50) => {
    const targets = missingCoordsRows.slice(0, limit);
    if (targets.length === 0) return;

    setIsGeocoding(true);
    stopGeoRef.current = false;
    setGeoProgress({ done: 0, total: targets.length, found: 0, failed: 0 });

    let found = 0;
    let failed = 0;

    for (let i = 0; i < targets.length; i++) {
      if (stopGeoRef.current) break;
      const row = targets[i];
      const parts = [row.straat_nummer, row.postcode, row.dorp, row.land || 'Belgium'].filter(Boolean);
      const query = parts.join(', ');

      const schoonStraat = (row.straat_nummer || '')
        .replace(/\b(bus|bte|b\.|app|verdiep|gelijkvloers|glv)\b.*$/i, '')
        .trim();

      const pogingen = [
        { q: [schoonStraat, row.postcode, row.dorp, row.land || 'Belgium'].filter(Boolean).join(', '), exact: true },
        { q: [schoonStraat.replace(/\d+.*$/, '').trim(), row.postcode, row.dorp, row.land || 'Belgium'].filter(Boolean).join(', '), exact: true },
        { q: [row.postcode, row.dorp, row.land || 'Belgium'].filter(Boolean).join(', '), exact: false },
      ].filter((p) => p.q.trim() !== '');

      let gevondenResultaat = null;

      for (const poging of pogingen) {
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(poging.q)}`
          );
          const json = await res.json();
          if (json && json.length > 0) {
            gevondenResultaat = {
              lat: parseFloat(json[0].lat),
              lon: parseFloat(json[0].lon),
              isExact: poging.exact && Boolean(schoonStraat),
            };
            break; // Stop zodra een poging raak is
          }
        } catch {
          // Ga door naar de volgende poging
        }
        // Kleine pauze tussen pogingen om OpenStreetMap niet te overbelasten
        await new Promise((resolve) => setTimeout(resolve, 1100));
      }

      if (gevondenResultaat) {
        const { error } = await supabase
          .from('waypoints_test_import')
          .update({
            latitude: gevondenResultaat.lat,
            longitude: gevondenResultaat.lon,
            is_exact: gevondenResultaat.isExact,
          })
          .eq('id', row.id);

        if (!error) {
          found++;
          setRijen((prev) =>
            prev.map((r) =>
              r.id === row.id
                ? { ...r, latitude: gevondenResultaat.lat, longitude: gevondenResultaat.lon, is_exact: gevondenResultaat.isExact }
                : r
            )
          );
        } else {
          failed++;
        }
      } else {
        failed++;
      }

      setGeoProgress({ done: i + 1, total: targets.length, found, failed });
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }

    setIsGeocoding(false);
  };

  if (authLaden) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <p className="text-slate-500 text-sm">Toegang controleren...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white p-6 rounded-lg border border-slate-200 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900 mb-1">Admin Login (Test)</h1>
          <p className="text-sm text-slate-600 mb-5">
            Log in met je beheerdersaccount om de gegevens te beheren.
          </p>

          {loginFout && (
            <div className="mb-4 p-2.5 rounded text-sm bg-rose-50 text-rose-800 border border-rose-200">
              {loginFout}
            </div>
          )}

          <form onSubmit={handleLogin} className="flex flex-col gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                E-mailadres
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full p-2.5 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Wachtwoord
              </label>
              <input
                type="password"
                required
                value={loginWachtwoord}
                onChange={(e) => setLoginWachtwoord(e.target.value)}
                className="w-full p-2.5 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={loginBezig}
              className="mt-2 w-full py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white rounded transition-colors"
            >
              {loginBezig ? 'Inloggen...' : 'Inloggen'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const filteredAll = rijen.filter((r) => {
    const mistCoords =
      r.latitude === null ||
      r.longitude === null ||
      r.latitude === '' ||
      r.longitude === '';

    if (onlyMissingCoords && !mistCoords) return false;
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
    <main className="min-h-screen bg-slate-50 p-4 md:p-8 text-slate-800">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Admin Test: waypoints_test_import
            </h1>
            <p className="text-sm text-slate-600">
              Ingelogd als <strong>{session.user.email}</strong> · <strong>{rijen.length}</strong> rijen ·{' '}
              <strong>{dubbeleParen.length}</strong> mogelijke dubbelen ·{' '}
              <strong>{missingCoordsRows.length}</strong> zonder coördinaten
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/test"
              className="px-3 py-2 text-sm font-medium bg-white border border-slate-300 rounded hover:bg-slate-100"
            >
              ← Testkaart
            </a>
            <button
              onClick={laadGegevens}
              className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 rounded hover:bg-slate-100"
            >
              ↻ Ververs
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2 text-sm font-medium bg-rose-50 text-rose-700 border border-rose-200 rounded hover:bg-rose-100"
            >
              Uitloggen
            </button>
          </div>
        </div>

        {melding && (
          <div
            className={`mb-4 p-3 rounded text-sm font-medium border ${
              melding.type === 'succes'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {melding.tekst}
          </div>
        )}

        {/* Tabbladen */}
        <div className="flex flex-wrap gap-2 mb-6 border-b border-slate-200 pb-2">
          <button
            onClick={() => setActiveTab('dubbels')}
            className={`px-4 py-2 rounded text-sm font-semibold ${
              activeTab === 'dubbels'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Mogelijke dubbelen ({dubbeleParen.length})
          </button>
          <button
            onClick={() => setActiveTab('geocoden')}
            className={`px-4 py-2 rounded text-sm font-semibold ${
              activeTab === 'geocoden'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Coördinaten ophalen ({missingCoordsRows.length})
          </button>
          <button
            onClick={() => setActiveTab('alle')}
            className={`px-4 py-2 rounded text-sm font-semibold ${
              activeTab === 'alle'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Alle rijen ({rijen.length})
          </button>
        </div>

        {loading ? (
          <p className="text-slate-500">Gegevens laden...</p>
        ) : activeTab === 'dubbels' ? (
          <>
            {/* Modal / Scherm om per veld te kiezen */}
            {actiefPaar && (
              <div className="mb-8 bg-white border-2 border-emerald-500 rounded-lg shadow-md p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-slate-900">
                    Samenvoegen: kies per veld wat je wilt behouden
                  </h2>
                  <button
                    onClick={() => setActiefPaar(null)}
                    className="text-sm text-slate-500 hover:text-slate-800"
                  >
                    Annuleren ✕
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="p-2 border border-slate-200 w-36">Veld</th>
                        <th className="p-2 border border-slate-200">Links (#{actiefPaar.a.id})</th>
                        <th className="p-2 border border-slate-200">Rechts (#{actiefPaar.b.id})</th>
                        <th className="p-2 border border-slate-200">Samenvoegen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {VELDEN.map(({ key, label }) => (
                        <tr key={key} className="hover:bg-slate-50">
                          <td className="p-2 border border-slate-200 font-semibold text-slate-700">{label}</td>
                          <td className="p-2 border border-slate-200">
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name={`keuze-${key}`}
                                checked={keuzes[key] === 'a'}
                                onChange={() => setKeuzes((p) => ({ ...p, [key]: 'a' }))}
                              />
                              <span>{actiefPaar.a[key] || <em className="text-slate-400">(leeg)</em>}</span>
                            </label>
                          </td>
                          <td className="p-2 border border-slate-200">
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name={`keuze-${key}`}
                                checked={keuzes[key] === 'b'}
                                onChange={() => setKeuzes((p) => ({ ...p, [key]: 'b' }))}
                              />
                              <span>{actiefPaar.b[key] || <em className="text-slate-400">(leeg)</em>}</span>
                            </label>
                          </td>
                          <td className="p-2 border border-slate-200">
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name={`keuze-${key}`}
                                checked={keuzes[key] === 'samenvoegen'}
                                onChange={() => setKeuzes((p) => ({ ...p, [key]: 'samenvoegen' }))}
                              />
                              <span className="text-emerald-800">
                                {combineerWaarden(actiefPaar.a[key], actiefPaar.b[key]) || (
                                  <em className="text-slate-400">(leeg)</em>
                                )}
                              </span>
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-3 mt-4">
                  <button
                    onClick={() => setActiefPaar(null)}
                    className="px-4 py-2 text-sm border border-slate-300 rounded hover:bg-slate-100"
                  >
                    Annuleren
                  </button>
                  <button
                    onClick={voegSamen}
                    disabled={bezig}
                    className="px-5 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded disabled:bg-slate-400"
                  >
                    {bezig ? 'Bezig...' : 'Definitief samenvoegen'}
                  </button>
                </div>
              </div>
            )}

            {/* Lijst van mogelijke dubbele paren */}
            {dubbeleParen.length === 0 ? (
              <div className="p-6 bg-white rounded border border-slate-200 text-emerald-700 font-medium">
                Geen mogelijke dubbele vermeldingen meer gevonden!
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {dubbeleParen.slice(0, 50).map((paar) => (
                  <div key={paar.key} className="bg-white rounded-lg border border-slate-200 shadow-sm p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="flex flex-wrap gap-1.5">
                        {paar.redenen.map((r, i) => (
                          <span
                            key={i}
                            className="text-xs font-semibold bg-amber-100 text-amber-900 px-2 py-0.5 rounded border border-amber-200"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => negeerPaar(paar)}
                          disabled={bezig}
                          className="px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300"
                        >
                          Geen dubbele (apart behouden)
                        </button>
                        <button
                          onClick={() => openSamenvoegen(paar)}
                          disabled={bezig}
                          className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded"
                        >
                          Dit is dubbel → Samenvoegen
                        </button>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4 text-sm">
                      <div className="bg-slate-50 p-3 rounded border border-slate-100">
                        <div className="font-bold text-slate-900">{paar.a.naam}</div>
                        <div className="text-xs text-slate-500 mb-1">ID #{paar.a.id}</div>
                        <div>{paar.a.straat_nummer} {paar.a.postcode} {paar.a.dorp}</div>
                        <div>{paar.a.email}</div>
                        <div>{paar.a.website}</div>
                        <div className="text-emerald-700 font-medium mt-1">{paar.a.beroep}</div>
                      </div>

                      <div className="bg-slate-50 p-3 rounded border border-slate-100">
                        <div className="font-bold text-slate-900">{paar.b.naam}</div>
                        <div className="text-xs text-slate-500 mb-1">ID #{paar.b.id}</div>
                        <div>{paar.b.straat_nummer} {paar.b.postcode} {paar.b.dorp}</div>
                        <div>{paar.b.email}</div>
                        <div>{paar.b.website}</div>
                        <div className="text-emerald-700 font-medium mt-1">{paar.b.beroep}</div>
                      </div>
                    </div>
                  </div>
                ))}
                {dubbeleParen.length > 50 && (
                  <p className="text-xs text-slate-500 text-center">
                    Eerste 50 van {dubbeleParen.length} mogelijke paren getoond. Zodra je er verwerkt, verschijnen de volgende automatisch.
                  </p>
                )}
              </div>
            )}
          </>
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
                  onClick={() => { stopGeoRef.current = true; }}
                  className="px-4 py-2 rounded bg-red-600 hover:bg-red-700 text-white font-semibold text-sm"
                >
                  Stoppen
                </button>
              )}
            </div>
            {(isGeocoding || geoProgress.total > 0) && (
              <div className="p-3 rounded bg-slate-50 border border-slate-200 text-sm">
                Voortgang: <strong>{geoProgress.done} / {geoProgress.total}</strong> |{' '}
                Gevonden: <strong className="text-emerald-700">{geoProgress.found}</strong> |{' '}
                Niet gevonden: <strong className="text-amber-700">{geoProgress.failed}</strong>
              </div>
            )}
          </div>
        ) : (
         <div>
            <div className="flex flex-wrap items-center gap-4 mb-4">
              <input
                type="text"
                placeholder="Filter op naam, dorp, e-mail, beroep..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                className="flex-1 min-w-[220px] p-2 text-sm border border-slate-300 rounded bg-white"
              />
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer bg-white px-3 py-2 border border-slate-300 rounded">
                <input
                  type="checkbox"
                  checked={onlyMissingCoords}
                  onChange={(e) => setOnlyMissingCoords(e.target.checked)}
                />
                Alleen zonder coördinaten ({missingCoordsRows.length})
              </label>
            </div>
            <div className="space-y-2">
              {filteredAll.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 bg-white rounded border border-slate-200 text-sm"
                >
                  <div>
                    <strong className="text-slate-900">{r.naam}</strong>
                    <span className="text-slate-500 ml-2">
                      {[r.straat_nummer, r.postcode, r.dorp].filter(Boolean).join(', ')}
                    </span>
                    {r.latitude !== null && r.latitude !== '' && (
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
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
