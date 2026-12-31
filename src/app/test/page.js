'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import dynamic from 'next/dynamic';
import LanguageSelector from '@/components/LanguageSelector';
import { translations } from '../translations';

const Map = dynamic(() => import('@/components/Map'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[500px] bg-slate-200 animate-pulse rounded-lg flex items-center justify-center text-slate-500">
      Kaart laden...
    </div>
  ),
});

export default function TestWaypointsPage() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [currentLang, setCurrentLang] = useState('nl');
  const [waypoints, setWaypoints] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [highlightedIds, setHighlightedIds] = useState([]);

  const [zoekterm, setZoekterm] = useState('');
  const [selectType, setSelectType] = useState('Alles');
  const [selectedBeroepen, setSelectedBeroepen] = useState([]);
  const toggleBeroep = (beroep) => {
    setSelectedBeroepen((prev) =>
      prev.includes(beroep)
        ? prev.filter((item) => item !== beroep)
        : [...prev, beroep]
    );
  };
  const [domeinZoek, setDomeinZoek] = useState('');
  const [domeinOpen, setDomeinOpen] = useState(false);

  const t = translations[currentLang] || translations.nl;

  // Controleer of de gebruiker al is ingelogd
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
    if (error) {
      setLoginError('Ongeldig e-mailadres of wachtwoord.');
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setWaypoints([]);
  };

  // Haal gegevens op uit waypoints_test_import en map naar het formaat van de kaart
  const fetchTestWaypoints = useCallback(async () => {
    setLoading(true);
    setFetchError('');

    let allRows = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from('waypoints_test_import')
        .select('*')
        .range(from, from + step - 1);

      if (error) {
        console.error('Fout bij ophalen testdata:', error);
        setFetchError(error.message || 'Kon testdata niet ophalen.');
        setWaypoints([]);
        setLoading(false);
        return;
      }

      if (!data || data.length === 0) break;
      allRows = allRows.concat(data);
      if (data.length < step) break;
      from += step;
    }

    const toNumber = (val) => {
      if (val === null || val === undefined || val === '') return null;
      const num = parseFloat(String(val).replace(',', '.'));
      return Number.isFinite(num) ? num : null;
    };

    const mapped = allRows.map((row) => ({
      ...row,
      latitude: toNumber(row.latitude),
      longitude: toNumber(row.longitude),
      adres: row.straat_nummer || '',
      gemeente: [row.postcode, row.dorp].filter(Boolean).join(' '),
      contact: row.telefoon || '',
      domeinen: row.beroep ? [row.beroep] : [],
    }));

    setWaypoints(mapped);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (session) {
      fetchTestWaypoints();
    }
  }, [session, fetchTestWaypoints]);

  const handleMarkerClick = useCallback((geklikteItems) => {
    if (!geklikteItems || geklikteItems.length === 0) return;
    const ids = geklikteItems.map((item) => item.id);
    setHighlightedIds(ids);

    const eersteElement = document.getElementById(`waypoint-${ids[0]}`);
    if (eersteElement) {
      eersteElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    setTimeout(() => {
      setHighlightedIds((huidige) => huidige.filter((id) => !ids.includes(id)));
    }, 4000);
  }, []);

  // 1. Laadscherm tijdens auth-check
  if (authLoading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        Toegang controleren...
      </main>
    );
  }

  // 2. Wachtwoordscherm als nog niet ingelogd
  if (!session) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50">
        <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow border border-slate-200">
          <h1 className="text-xl font-bold text-slate-900 mb-1">
            Testomgeving Waypoints
          </h1>
          <p className="text-sm text-slate-600 mb-4">
            Log in met je Supabase beheerdersaccount om de{' '}
            <code className="bg-slate-100 px-1 rounded">waypoints_test_import</code>{' '}
            database te bekijken.
          </p>
          <form onSubmit={handleLogin} className="flex flex-col gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
                E-mail
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
                Wachtwoord
              </label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            {loginError && (
              <p className="text-sm text-red-600 bg-red-50 p-2 rounded border border-red-200">
                {loginError}
              </p>
            )}
            <button
              type="submit"
              className="mt-1 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 rounded transition-colors"
            >
              Inloggen
            </button>
          </form>
        </div>
      </main>
    );
  }

  // Filteropties opbouwen uit de echte testdata
  const uniekeTypes = Array.from(
    new Set(waypoints.map((w) => w.type).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, currentLang));

const beroepenObj = {};
  waypoints.forEach((w) => {
    if (!w.beroep) return;
    String(w.beroep)
      .split(/[,;|]/)
      .map((d) => d.trim())
      .filter(Boolean)
      .forEach((d) => {
        const key = d.toLowerCase();
        if (!beroepenObj[key]) {
          beroepenObj[key] = d.charAt(0).toUpperCase() + d.slice(1);
        }
      });
  });

  const uniekeBeroepen = Object.values(beroepenObj).sort((a, b) =>
    a.localeCompare(b, currentLang, { sensitivity: 'base' })
  );

  const suggestiesDomein = uniekeBeroepen.filter((b) =>
    b.toLowerCase().includes(domeinZoek.toLowerCase())
  );

  const gefilterdeWaypoints = waypoints.filter((item) => {
    const zoek = zoekterm.toLowerCase();
    const matchZoekterm =
      zoekterm === '' ||
      (item.naam && item.naam.toLowerCase().includes(zoek)) ||
      (item.straat_nummer && item.straat_nummer.toLowerCase().includes(zoek)) ||
      (item.dorp && item.dorp.toLowerCase().includes(zoek)) ||
      (item.postcode && String(item.postcode).toLowerCase().includes(zoek)) ||
      (item.land && item.land.toLowerCase().includes(zoek)) ||
      (item.beroep && item.beroep.toLowerCase().includes(zoek)) ||
      (item.telefoon && item.telefoon.toLowerCase().includes(zoek)) ||
      (item.email && item.email.toLowerCase().includes(zoek)) ||
      (item.website && item.website.toLowerCase().includes(zoek));

    const matchType = selectType === 'Alles' || item.type === selectType;
    const matchBeroep =
      selectedBeroepen.length === 0 ||
      (item.beroep &&
        selectedBeroepen.some((gekozen) =>
          String(item.beroep)
            .toLowerCase()
            .includes(gekozen.trim().toLowerCase())
        ));
    
    return matchZoekterm && matchType && matchBeroep;
  });

  gefilterdeWaypoints.sort((a, b) =>
    (a.naam || '').localeCompare(b.naam || '', currentLang, {
      sensitivity: 'base',
    })
  );

  const kaartWaypoints = gefilterdeWaypoints.filter(
    (item) =>
      item.latitude !== null &&
      item.longitude !== null &&
      item.latitude !== '' &&
      item.longitude !== ''
  );

  return (
    <main className="min-h-screen p-4 md:p-8 bg-slate-50 text-slate-800">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div>
            <span className="inline-block text-xs font-bold uppercase tracking-wide bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded mb-1">
              Testomgeving (waypoints_test_import)
            </span>
            <h1 className="text-3xl font-bold text-slate-900">
              {t.headerTitle}
            </h1>
            <p className="text-slate-600 mt-1">
              Ingelogd als {session.user.email}
            </p>
          </div>
          <div className="flex items-center gap-3 self-start sm:self-center">
            <LanguageSelector
              currentLang={currentLang}
              onLanguageChange={setCurrentLang}
            />
            <button
              type="button"
              onClick={handleLogout}
              className="text-sm px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium"
            >
              Uitloggen
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="mb-6 p-4 bg-white rounded-lg border border-slate-200 shadow-sm grid gap-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
              {t.search.label}
            </label>
            <input
              type="text"
              placeholder={t.search.placeholder}
              value={zoekterm}
              onChange={(e) => setZoekterm(e.target.value)}
              className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
              {t.search.typeLabel}
            </label>
            <select
              value={selectType}
              onChange={(e) => setSelectType(e.target.value)}
              className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
            >
              <option value="Alles">{t.search.all}</option>
              {uniekeTypes.map((typeOpt) => (
                <option key={typeOpt} value={typeOpt}>
                  {typeOpt}
                </option>
              ))}
            </select>
          </div>

        <div className="relative">
            <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
              Beroep / Discipline
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder={
                  selectedBeroepen.length > 0
                    ? `${selectedBeroepen.length} geselecteerd — typ om bij te zoeken...`
                    : 'Typ om te zoeken (of vink aan)...'
                }
                value={domeinZoek}
                onFocus={() => setDomeinOpen(true)}
                onBlur={() => setTimeout(() => setDomeinOpen(false), 200)}
                onChange={(e) => {
                  setDomeinZoek(e.target.value);
                  setDomeinOpen(true);
                }}
                className="w-full p-2 pr-8 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              />
              {(selectedBeroepen.length > 0 || domeinZoek) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBeroepen([]);
                    setDomeinZoek('');
                  }}
                  className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700 font-bold"
                  title="Wis alle filters"
                >
                  ×
                </button>
              )}
            </div>

            {/* Geselecteerde tags onder het invoervak */}
            {selectedBeroepen.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {selectedBeroepen.map((b) => (
                  <span
                    key={b}
                    className="inline-flex items-center gap-1 text-xs bg-emerald-100 text-emerald-900 border border-emerald-200 px-2 py-0.5 rounded-full"
                  >
                    {b}
                    <button
                      type="button"
                      onClick={() => toggleBeroep(b)}
                      className="text-emerald-700 hover:text-emerald-950 font-bold"
                      title={`Verwijder ${b}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {domeinOpen && (
              <ul className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded border border-slate-200 bg-white shadow-lg text-sm">
                <li
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSelectedBeroepen([]);
                    setDomeinZoek('');
                  }}
                  className="cursor-pointer px-3 py-2 hover:bg-emerald-50 font-semibold text-slate-700 border-b border-slate-100"
                >
                  {t.search.all} (alles tonen)
                </li>
                {suggestiesDomein.length === 0 ? (
                  <li className="px-3 py-2 text-slate-400 italic">
                    Geen resultaten
                  </li>
                ) : (
                  suggestiesDomein.map((b) => {
                    const isChecked = selectedBeroepen.includes(b);
                    return (
                      <li
                        key={b}
                        onMouseDown={(e) => {
                          e.preventDefault(); // Houdt het menu open zodat je rustig meerdere items kunt aanvinken
                          toggleBeroep(b);
                        }}
                        className={`cursor-pointer px-3 py-2 flex items-center gap-2 hover:bg-emerald-50 ${
                          isChecked
                            ? 'bg-emerald-50 font-semibold text-emerald-900'
                            : 'text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          className="accent-emerald-600 pointer-events-none"
                        />
                        <span>{b}</span>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </div>
        </div>

        {fetchError && (
          <p className="mb-4 text-sm text-red-700 bg-red-50 p-3 rounded border border-red-200">
            Fout bij laden: {fetchError}
          </p>
        )}

        {/* Kaart (HAAL DE SPATIE TUSSEN < EN Map WEG!) */}
        <div className="mb-8 w-full h-[500px]">
          <Map waypoints={kaartWaypoints} onMarkerClick={handleMarkerClick} />
        </div>

        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-bold text-slate-900">
            {t.search.overviewTitle}
          </h2>
          <span className="text-sm text-slate-500 font-medium">
            {gefilterdeWaypoints.length} {t.search.shown} {waypoints.length}{' '}
            {t.search.shownEnd}
          </span>
        </div>

        {loading ? (
          <p className="text-gray-500">{t.search.loading}</p>
        ) : gefilterdeWaypoints.length === 0 ? (
          <p className="text-amber-600 bg-amber-50 p-4 rounded-lg border border-amber-200">
            {t.search.noResults}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {gefilterdeWaypoints.map((item) => {
              const locatieDelen = [
                item.straat_nummer,
                [item.postcode, item.dorp].filter(Boolean).join(' '),
                item.land,
              ].filter(Boolean);

              const isHighlighted = highlightedIds.includes(item.id);

              return (
                <div
                  key={item.id}
                  id={`waypoint-${item.id}`}
                  className={`p-5 rounded-lg shadow border transition-all duration-500 ${
                    isHighlighted
                      ? 'bg-emerald-50 border-emerald-500 ring-4 ring-emerald-200 scale-[1.01]'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <h3 className="text-xl font-bold text-slate-900">
                      {item.naam}
                    </h3>
                    {item.status && (
                      <span className="text-xs bg-slate-100 text-slate-700 font-semibold px-2 py-0.5 rounded border border-slate-200">
                        {item.status}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-slate-500 mb-2">
                    Type: {item.type || '-'} | {t.search.locationLabel || 'Locatie'}:{' '}
                    {locatieDelen.join(', ') || '-'}
                  </p>

                  {item.beroep && (
                    <span className="inline-block text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-1 rounded mb-2">
                      {item.beroep}
                    </span>
                  )}

                  {item.telefoon && (
                    <p className="text-sm text-slate-700">Tel: {item.telefoon}</p>
                  )}
                  {item.email && (
                    <p className="text-sm text-slate-700">
                      E-mail:{' '}
                      <a
                        href={`mailto:${item.email}`}
                        className="text-emerald-600 underline"
                      >
                        {item.email}
                      </a>
                    </p>
                  )}
                  {item.website && (
                    <p className="text-sm text-slate-700">
                      Website:{' '}
                      <a
                        href={
                          item.website.startsWith('http')
                            ? item.website
                            : `https://${item.website}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-600 underline"
                      >
                        {item.website}
                      </a>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
