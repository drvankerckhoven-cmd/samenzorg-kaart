'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';
import dynamic from 'next/dynamic';
import AddWaypointForm from '@/components/AddWaypointForm';
import LanguageSelector from '@/components/LanguageSelector';
import { translations } from './translations';

const Map = dynamic(() => import('@/components/Map'), { 
  ssr: false,
  loading: () => (
    <div className="w-full h-[500px] bg-slate-200 animate-pulse rounded-lg flex items-center justify-center text-slate-500">
      Kaart laden...
    </div>
  )
});

function getIsoDate(d) {
  return d.toISOString().split('T')[0];
}

function formatEuropeseDatum(isoDate) {
  if (!isoDate) return '';
  const [jaar, maand, dag] = isoDate.split('-');
  if (!jaar || !maand || !dag) return isoDate;
  return `${dag}/${maand}/${jaar}`;
}

const EXTRA_LABELS = {
  nl: {
    locatie: 'Locatie',
    alfabetisch: 'Alfabetisch',
    opDatum: 'Op datum',
    vertaalTekst: 'Vertaal tekst',
  },
  fr: {
    locatie: 'Lieu',
    alfabetisch: 'Alphabétique',
    opDatum: 'Par date',
    vertaalTekst: 'Traduire le texte',
  },
  en: {
    locatie: 'Location',
    alfabetisch: 'Alphabetical',
    opDatum: 'By date',
    vertaalTekst: 'Translate text',
  },
  de: {
    locatie: 'Standort',
    alfabetisch: 'Alphabetisch',
    opDatum: 'Nach Datum',
    vertaalTekst: 'Text übersetzen',
  },
  es: {
    locatie: 'Ubicación',
    alfabetisch: 'Alfabético',
    opDatum: 'Por fecha',
    vertaalTekst: 'Traducir texto',
  },
};

export default function Home() {
  const [currentLang, setCurrentLang] = useState('nl');
  const [waypoints, setWaypoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [highlightedIds, setHighlightedIds] = useState([]);

  const [zoekterm, setZoekterm] = useState('');
  const [selectType, setSelectType] = useState('Alles');
  const [selectDomein, setSelectDomein] = useState('Alles');
  const [sorteerOptie, setSorteerOptie] = useState('alfabetisch'); // 'alfabetisch' of 'datum'

  // Standaard datums: vandaag tot 12 maanden vooruit
  const vandaag = new Date();
  const eenJaarLater = new Date();
  eenJaarLater.setFullYear(vandaag.getFullYear() + 1);

  const [datumVan, setDatumVan] = useState(getIsoDate(vandaag));
  const [datumTot, setDatumTot] = useState(getIsoDate(eenJaarLater));

  const t = translations[currentLang] || translations.nl;
  const extra = EXTRA_LABELS[currentLang] || EXTRA_LABELS.nl;

  const vertaalType = useCallback((dbType) => {
    if (!dbType) return '';
    if (dbType === 'Zorgverlener') return t.form.types.zorgverlener;
    if (dbType === 'Organisatie / Initiatief' || dbType === 'Initiatief') return t.form.types.organisatie;
    if (dbType === 'Activiteit') return t.form.types.activiteit;
    return dbType;
  }, [t]);

  const formatActiviteitBadge = useCallback((item) => {
    if (!item.event_date) return '';
    const locale = currentLang === 'nl' ? 'nl-BE' : currentLang;
    const dateOpts = { day: 'numeric', month: 'long', year: 'numeric' };
    const startDatumStr = new Date(item.event_date).toLocaleDateString(locale, dateOpts);

    const heeftEindDatum = item.event_end_date && item.event_end_date !== item.event_date;
    const eindDatumStr = heeftEindDatum
      ? new Date(item.event_end_date).toLocaleDateString(locale, dateOpts)
      : '';

    let tekst = startDatumStr;
    if (item.event_start_time) tekst += ` (${item.event_start_time}`;
    if (heeftEindDatum) {
      if (item.event_start_time) tekst += ')';
      tekst += ` – ${eindDatumStr}`;
      if (item.event_end_time) tekst += ` (${item.event_end_time})`;
    } else if (item.event_end_time) {
      tekst += item.event_start_time ? ` - ${item.event_end_time})` : ` (tot ${item.event_end_time})`;
    } else if (item.event_start_time) {
      tekst += ')';
    }
    return tekst;
  }, [currentLang]);

  const fetchWaypoints = useCallback(async () => {
    const { data, error } = await supabase
      .from('waypoints')
      .select('*');

    if (error) {
      console.error('Fout bij ophalen gegevens:', JSON.stringify(error, null, 2));
    } else {
      setWaypoints(data || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchWaypoints();
  }, [fetchWaypoints]);

  // Lees URL-parameters uit bij het openen (bijv. ?type=activiteit of ?lang=fr)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);

    const typeParam = (params.get('type') || '').toLowerCase().trim();
    if (typeParam === 'activiteit' || typeParam === 'activiteiten') {
      setSelectType('Activiteit');
      setSorteerOptie('datum'); // handig: bij activiteiten meteen op datum sorteren
    } else if (typeParam === 'zorgverlener' || typeParam === 'zorgverleners') {
      setSelectType('Zorgverlener');
    } else if (typeParam === 'organisatie' || typeParam === 'organisaties' || typeParam === 'initiatief') {
      setSelectType('Organisatie / Initiatief');
    }

    const langParam = (params.get('lang') || '').toLowerCase().trim();
    if (langParam && translations[langParam]) {
      setCurrentLang(langParam);
    }
  }, []);

  // Klik op een marker op de kaart: scroll naar het overzichtskaartje en laat het oplichten
  const handleMarkerClick = useCallback((geklikteItems) => {
    if (!geklikteItems || geklikteItems.length === 0) return;

    const ids = geklikteItems.map((item) => item.id);
    setHighlightedIds(ids);

    // Zoek het eerste bijbehorende kaartje in het overzicht en scrol er soepel naartoe
    const eersteElement = document.getElementById(`waypoint-${ids[0]}`);
    if (eersteElement) {
      eersteElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // Haal de groene markering na 4 seconden weer rustig weg
    setTimeout(() => {
      setHighlightedIds((huidige) =>
        huidige.filter((id) => !ids.includes(id))
      );
    }, 4000);
  }, []);

  const vasteTypeOpties = [
    { key: 'Alles', label: t.search.all },
    { key: 'Zorgverlener', label: t.form.types.zorgverlener },
    { key: 'Organisatie / Initiatief', label: t.form.types.organisatie },
    { key: 'Activiteit', label: t.form.types.activiteit }
  ];

  const alleDomeinenSet = new Set();
  waypoints.forEach(w => {
    if (Array.isArray(w.domeinen)) {
      w.domeinen.forEach(d => {
        if (d && d.trim()) alleDomeinenSet.add(d.trim());
      });
    }
  });

  const gesorteerdeDomeinen = Array.from(alleDomeinenSet).sort((a, b) => 
    a.localeCompare(b, currentLang, { sensitivity: 'base' })
  );
  const alleDomeinen = [t.search.all, ...gesorteerdeDomeinen];

  const gefilterdeWaypoints = waypoints.filter((item) => {
    const zoek = zoekterm.toLowerCase();

    const matchZoekterm = zoekterm === '' || 
      (item.naam && item.naam.toLowerCase().includes(zoek)) ||
      (item.locatie_naam && item.locatie_naam.toLowerCase().includes(zoek)) ||
      (item.gemeente && item.gemeente.toLowerCase().includes(zoek)) ||
      (item.land && item.land.toLowerCase().includes(zoek)) ||
      (item.adres && item.adres.toLowerCase().includes(zoek)) ||
      (item.description && item.description.toLowerCase().includes(zoek)) ||
      (item.contact && item.contact.toLowerCase().includes(zoek)) ||
      (item.email && item.email.toLowerCase().includes(zoek)) ||
      (item.website && item.website.toLowerCase().includes(zoek));

    const matchType = selectType === 'Alles' || selectType === t.search.all || item.type === selectType;

    const matchDomein = selectDomein === t.search.all || selectDomein === 'Alles' || 
      (Array.isArray(item.domeinen) && item.domeinen.includes(selectDomein));

    let matchDatum = true;
    if (item.type === 'Activiteit' && item.event_date) {
      const effectieveEindDatum = item.event_end_date || item.event_date;
      if (datumVan && effectieveEindDatum < datumVan) matchDatum = false;
      if (datumTot && item.event_date > datumTot) matchDatum = false;
    }

    return matchZoekterm && matchType && matchDomein && matchDatum;
  });

  gefilterdeWaypoints.sort((a, b) => {
    if (sorteerOptie === 'datum') {
      const datumA = a.event_date ? new Date(a.event_date).getTime() : Infinity;
      const datumB = b.event_date ? new Date(b.event_date).getTime() : Infinity;
      if (datumA !== datumB) {
        return datumA - datumB;
      }
    }
    const naamA = a.naam ? a.naam.trim() : '';
    const naamB = b.naam ? b.naam.trim() : '';
    return naamA.localeCompare(naamB, currentLang, { sensitivity: 'base' });
  });

  const kaartWaypoints = gefilterdeWaypoints.filter(
    (item) => item.latitude !== null && item.longitude !== null && item.latitude !== '' && item.longitude !== ''
  );

  return (
    <main className="min-h-screen p-4 md:p-8 bg-slate-50 text-slate-800">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">
              {t.headerTitle}
            </h1>
            <p className="text-slate-600 mt-1">
              {t.headerSubtitle}
            </p>
          </div>
          <div className="self-start sm:self-center">
            <LanguageSelector 
              currentLang={currentLang} 
              onLanguageChange={setCurrentLang} 
            />
          </div>
        </div>

        <AddWaypointForm onWaypointAdded={fetchWaypoints} currentLang={currentLang} />

        <div className="mb-6 p-4 bg-white rounded-lg border border-slate-200 shadow-sm flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">{t.search.label}</label>
              <input
                type="text"
                placeholder={t.search.placeholder}
                value={zoekterm}
                onChange={(e) => setZoekterm(e.target.value)}
                className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">{t.search.typeLabel}</label>
              <select
                value={selectType}
                onChange={(e) => setSelectType(e.target.value)}
                className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              >
                {vasteTypeOpties.map((optie) => (
                  <option key={optie.key} value={optie.key}>
                    {optie.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">{t.search.domainLabel}</label>
              <select
                value={selectDomein}
                onChange={(e) => setSelectDomein(e.target.value)}
                className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              >
                {alleDomeinen.map((domein, idx) => (
                  <option key={idx} value={domein}>{domein}</option>
                ))}
              </select>
            </div>
          </div>

          {selectType === 'Activiteit' && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 bg-amber-50/50 p-3 rounded">
              <div>
                <label className="block text-xs font-semibold uppercase text-amber-900 mb-1">
                  📅 {t.search.dateFromLabel}
                </label>
                <div className="relative w-48">
                  <input
                    type="date"
                    lang="nl-BE"
                    value={datumVan}
                    onChange={(e) => setDatumVan(e.target.value)}
                    className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white text-transparent selection:bg-transparent"
                  />
                  <span className="pointer-events-none absolute left-2.5 top-2 text-sm text-slate-800">
                    {formatEuropeseDatum(datumVan)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-amber-900 mb-1">
                  📅 {t.search.dateToLabel}
                </label>
                <div className="relative w-48">
                  <input
                    type="date"
                    lang="nl-BE"
                    value={datumTot}
                    onChange={(e) => setDatumTot(e.target.value)}
                    className="w-full p-2 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white text-transparent selection:bg-transparent"
                  />
                  <span className="pointer-events-none absolute left-2.5 top-2 text-sm text-slate-800">
                    {formatEuropeseDatum(datumTot)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center mb-3 px-1">
          <div className="flex items-center gap-2 text-sm text-slate-700 bg-rose-50/80 border border-rose-200 px-3 py-1.5 rounded-md">
            <span className="inline-block w-3.5 h-3.5 rounded-full bg-rose-500 border border-white shadow-sm shrink-0"></span>
            <span className="font-medium text-rose-950">
              {t.search.regionalLegend}
            </span>
          </div>
        </div>

        <div className="mb-8 w-full h-[500px]">
  <Map waypoints={kaartWaypoints} onMarkerClick={handleMarkerClick} />
</div>

        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-bold text-slate-900">{t.search.overviewTitle}</h2>
            <div className="inline-flex rounded-md shadow-sm border border-slate-300 overflow-hidden text-sm">
              <button
                type="button"
                onClick={() => setSorteerOptie('alfabetisch')}
                className={`px-3 py-1.5 font-medium transition-colors ${
                  sorteerOptie === 'alfabetisch'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t.search.sortAlphabetical || extra.alfabetisch}
              </button>
              <button
                type="button"
                onClick={() => setSorteerOptie('datum')}
                className={`px-3 py-1.5 font-medium border-l border-slate-300 transition-colors ${
                  sorteerOptie === 'datum'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t.search.sortByDate || extra.opDatum}
              </button>
            </div>
          </div>
          <span className="text-sm text-slate-500 font-medium">
            {gefilterdeWaypoints.length} {t.search.shown} {waypoints.length} {t.search.shownEnd}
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
                item.locatie_naam,
                item.gemeente,
                item.land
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
                    <h3 className="text-xl font-bold text-slate-900">{item.naam}</h3>
                    {item.type === 'Activiteit' && item.event_date && (
                      <span className="text-xs bg-amber-100 text-amber-800 font-bold px-2 py-1 rounded border border-amber-200">
                        📅 {formatActiviteitBadge(item)}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-slate-500 mb-2">
                    Type: {vertaalType(item.type)} | {t.search.locationLabel || extra.locatie}: {locatieDelen.join(', ')}
                  </p>
                  
                  {item.contact && <p className="text-sm text-slate-700">Tel: {item.contact}</p>}
                  {item.email && <p className="text-sm text-slate-700">E-mail: <a href={`mailto:${item.email}`} className="text-emerald-600 underline">{item.email}</a></p>}
                  {item.website && <p className="text-sm text-slate-700">Website: <a href={item.website.startsWith('http') ? item.website : `https://${item.website}`} target="_blank" rel="noopener noreferrer" className="text-emerald-600 underline">{item.website}</a></p>}

                  {item.description && (
                    <div className="my-2 bg-slate-50 p-2 rounded border border-slate-100">
                      <p className="text-sm text-slate-600 italic">
                        "{item.description}"
                      </p>
                      {currentLang !== 'nl' && (
                        <a
                          href={`https://translate.google.com/?sl=auto&tl=${currentLang}&text=${encodeURIComponent(item.description)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block mt-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 underline"
                        >
                          {t.search.translateText || extra.vertaalTekst} ↗
                        </a>
                      )}
                    </div>
                  )}
                  {item.domeinen && item.domeinen.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-3">
                      {item.domeinen.map((domein, index) => (
                        <span key={index} className="text-xs bg-slate-100 text-slate-600 px-2 py-1 rounded">
                          {domein}
                        </span>
                      ))}
                    </div>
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
