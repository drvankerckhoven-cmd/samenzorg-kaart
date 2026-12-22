'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { supabase } from '../supabase';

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

export default function AdminDeduplicatiePage() {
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
  const [actiefPaar, setActiefPaar] = useState(null);
  const [keuzes, setKeuzes] = useState({});
  const [bezig, setBezig] = useState(false);

  // Controleer of de beheerder al is ingelogd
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

  const laadGegevens = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const [resRijen, resGenegeerd] = await Promise.all([
      supabase.from('waypoints_test_import').select('*').order('id', { ascending: true }),
      supabase.from('genegeerde_dubbelen').select('id_1, id_2'),
    ]);

    if (resRijen.error) {
      setMelding({ type: 'fout', tekst: `Fout bij laden: ${resRijen.error.message}` });
    } else {
      setRijen(resRijen.data || []);
    }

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

  if (authLaden) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <p className="text-slate-500 text-sm">Toegang controleren...</p>
      </main>
    );
  }

  // Niet ingelogd? Toon alleen het veilige inlogscherm
  if (!session) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white p-6 rounded-lg border border-slate-200 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900 mb-1">Admin Login</h1>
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

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-8 text-slate-800">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Admin Test: Mogelijke dubbelen ({dubbeleParen.length})
            </h1>
            <p className="text-sm text-slate-600">
              Ingelogd als <strong>{session.user.email}</strong> · {rijen.length} rijen in <code>waypoints_test_import</code>.
            </p>
          </div>
          <div className="flex gap-2">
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
        {loading ? (
          <p className="text-slate-500">Gegevens laden...</p>
        ) : dubbeleParen.length === 0 ? (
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
      </div>
    </main>
  );
}
