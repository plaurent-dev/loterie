import Head from 'next/head';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GiftArt, Icon } from '../components/Icons.js';

function prizeIcon(name) {
  return /senseo|barist|cafeti|bouilloire/i.test(name) ? 'coffee' : 'gift';
}

class ClosedError extends Error {}

async function readResponse(response) {
  const data = await response.json();
  if (data.locked) throw new ClosedError(data.message || 'Le tirage a déjà été effectué et ne peut pas être rejoué.');
  if (!response.ok) throw new Error(data.message || `Erreur du serveur (${response.status}).`);
  return data;
}

export default function Home() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [ticker, setTicker] = useState(0);
  const [autoRunning, setAutoRunning] = useState(false);
  const [locked, setLocked] = useState(false);
  const requestVersion = useRef(0);
  const busyRef = useRef(false);
  const autoRef = useRef(false);
  const nextDrawAt = useRef(0);
  const pendingRequest = useRef(null);
  const exportToken = useRef(null);

  const closePage = useCallback(() => {
    autoRef.current = false;
    exportToken.current = null;
    setAutoRunning(false);
    setCelebrate(false);
    setState(null);
    setLocked(true);
  }, []);

  const refresh = useCallback(async () => {
    if (busyRef.current || autoRef.current) return;
    const version = ++requestVersion.current;
    try {
      const data = await fetch('/api/lottery', { cache: 'no-store' }).then(readResponse);
      if (version === requestVersion.current) {
        setState(data);
        setError('');
      }
    } catch (problem) {
      if (version === requestVersion.current) {
        if (problem instanceof ClosedError) closePage();
        else setError(problem.message);
      }
    }
  }, [closePage]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setTicker((value) => value + 1), 110);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    if (!celebrate) return;
    const timer = setTimeout(() => setCelebrate(false), 5000);
    return () => clearTimeout(timer);
  }, [celebrate]);

  useEffect(() => {
    if (!autoRunning) return;
    function warnBeforeLeaving(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [autoRunning]);

  const launch = useCallback(async () => {
    if (busyRef.current || !state?.remainingPlayers || !autoRef.current) return;
    busyRef.current = true;
    ++requestVersion.current;
    setBusy(true);
    setError('');
    setCelebrate(false);
    nextDrawAt.current = performance.now() + 4000;
    try {
      const body = pendingRequest.current || {
        requestId: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
        revision: state.results.length,
        count: 10,
      };
      pendingRequest.current = body;
      const responsePromise = fetch('/api/lottery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(async (response) => {
        // A server response resolves whether the request was committed; a network failure must keep the same key.
        if (response.status < 500) pendingRequest.current = null;
        return readResponse(response);
      });
      const [data] = await Promise.all([responsePromise, new Promise((resolve) => setTimeout(resolve, 550))]);
      pendingRequest.current = null;
      if (data.exportToken) exportToken.current = data.exportToken;
      setState(data);
      setCelebrate(true);
      nextDrawAt.current = Math.max(nextDrawAt.current, performance.now() + 3000);
      if (!data.remainingPlayers) {
        autoRef.current = false;
        setAutoRunning(false);
      }
    } catch (problem) {
      autoRef.current = false;
      setAutoRunning(false);
      if (problem instanceof ClosedError) closePage();
      else setError(`${problem.message} Cliquez sur « Actualiser » pour vérifier les résultats avant de continuer.`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [state, closePage]);

  useEffect(() => {
    if (!autoRunning || busy || !state?.remainingPlayers) return;
    const timer = setTimeout(launch, Math.max(0, nextDrawAt.current - performance.now()));
    return () => clearTimeout(timer);
  }, [autoRunning, busy, state, launch]);

  function startShow() {
    if (autoRef.current || busyRef.current || !state?.remainingPlayers || exporting) return;
    nextDrawAt.current = performance.now();
    autoRef.current = true;
    setAutoRunning(true);
  }

  async function exportPdf() {
    if (autoRef.current || busyRef.current || exporting || !exportToken.current) return;
    setExporting(true);
    setError('');
    try {
      const response = await fetch('/api/export-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: exportToken.current }),
      });
      if (!response.ok) {
        await readResponse(response);
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'palmares-loterie-noel.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      closePage();
    } catch (problem) {
      if (problem instanceof ClosedError) closePage();
      else setError(problem.message);
    } finally {
      setExporting(false);
    }
  }

  const latest = state?.results[0];
  const batchResults = state?.results.slice(0, Math.min(state.lastDrawCount, 10)).reverse() || [];
  const complete = state?.remainingPlayers === 0;
  const progress = state ? Math.round((state.results.length / state.totalPlayers) * 100) : 0;
  const rollingPrize = state?.inventory[ticker % state.inventory.length]?.name;

  if (locked || !state) {
    return (
      <>
        <Head><title>{locked ? 'Tirage terminé' : 'La loterie de Noël'}</title></Head>
        <main className="closed-page">
          <div className="closed-medallion"><Icon name={locked ? 'lock' : 'gift'} size={46} /></div>
          <h1>{locked ? 'Le tirage a déjà été effectué et ne peut pas être rejoué.' : 'Un instant de magie…'}</h1>
          <p>{locked ? 'Le tirage est terminé. Merci à tous !' : error || 'Les lutins préparent la soirée.'}</p>
          {!locked && error && <button className="button subtle" onClick={refresh}>Réessayer</button>}
        </main>
      </>
    );
  }

  return (
    <>
      <Head>
        <title>Le Noël des chanceux · La grande loterie</title>
        <meta name="description" content="Un peu de magie, beaucoup de cadeaux. La grande loterie de Noël : un participant, un cadeau, un grand sourire." />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <div className="snowfall" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
      <div className="site-shell projection">
        <header className="topbar">
          <div className="brand"><span className="brand-symbol"><Icon name="gift" size={25} /></span><span>LE NOËL <b>DES CHANCEUX</b></span></div>
          <div className="edition"><span /> ÉDITION DE NOËL <span className="edition-year">{new Date().getFullYear()}</span></div>
          <div className="topbar-actions">
            <button className="button subtle small-button" onClick={refresh} disabled={busy || autoRunning}><Icon name="refresh" size={15} /><span>Actualiser</span></button>
          </div>
        </header>

        <main>
          <section className="hero">
            <span className="ornament ornament-left" aria-hidden="true" /><span className="ornament ornament-right" aria-hidden="true" />
            <div className="eyebrow"><span /> QUE LA MAGIE OPÈRE <span /></div>
            <h1>La grande loterie <em>de Noël<span className="title-star" aria-hidden="true">✦</span></em></h1>
            <p>Un peu de chance. Beaucoup de cadeaux. <strong>Et des sourires pour tous.</strong></p>
            <div className="hero-tag"><Icon name="star" size={13} /> Un participant, un cadeau, un grand sourire <Icon name="star" size={13} /></div>
          </section>

          {error && <div className="error-banner" role="alert"><strong>Le lutin a un message :</strong> {error} <button onClick={refresh} disabled={busy || autoRunning}>Actualiser</button></div>}

          <section className="stats" aria-label="Avancement de la loterie">
            <div className="stat"><span className="stat-icon"><Icon name="people" size={24} /></span><div><strong>{state?.totalPlayers ?? '—'}</strong><span>participants uniques</span></div></div>
            <div className="stat"><span className="stat-icon"><Icon name="gift" size={24} /></span><div><strong>{state?.remainingPrizes ?? '—'}<small> / {state?.totalPrizes ?? '—'}</small></strong><span>cadeaux à gagner</span></div></div>
            <div className="stat"><span className="stat-icon"><Icon name="trophy" size={24} /></span><div><strong>{state?.results.length ?? '—'}</strong><span>heureux gagnants</span></div></div>
            <div className="stat progress-stat"><div className="progress-title"><span>La hotte se vide…</span><strong>{progress}%</strong></div><div className="progress-track"><span style={{ width: `${progress}%` }} /></div><span>{state?.remainingPlayers ?? '—'} sourires à distribuer</span></div>
          </section>

          <div className="draw-layout">
            <section className={`draw-card ${busy ? 'is-spinning' : ''} ${celebrate ? 'celebrating' : ''}`} aria-label="Machine à cadeaux">
              <div className="card-kicker"><span className="live-dot" /> LA MACHINE À CADEAUX <span className="kicker-star">✦</span></div>
              <div className="marquee">
                <div className="marquee-inner">
                  <div className="machine-topline"><span>★</span> {busy ? 'LES LUTINS SONT AU TRAVAIL' : batchResults.length > 1 ? `${state.lastDrawCount > 10 ? 'LES 10 DERNIERS' : `NOS ${batchResults.length}`} HEUREUX GAGNANTS` : complete ? 'LA HOTTE A FAIT DES HEUREUX' : latest ? 'ET LE CADEAU EST POUR…' : 'LES PROCHAINS CHANCEUX, C’EST…'} <span>★</span></div>
                  <div className={`gift-stage ${latest && !busy ? 'has-result' : ''} ${batchResults.length > 1 && !busy ? 'batch-stage' : ''}`}>
                    {celebrate && <div className="confetti" aria-hidden="true">{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
                    <div className="gift-halo" />
                    {latest && !busy ? batchResults.length > 1 ? (
                      <div className="batch-results" aria-label="Gagnants du dernier groupe">
                        {batchResults.map((row) => (
                          <article className="batch-winner" key={row.sequence}>
                            <span className="batch-number">CHANCEUX N° {String(row.sequence).padStart(3, '0')}</span>
                            <span className="batch-icon"><Icon name={prizeIcon(row.prize)} size={30} /></span>
                            <h2>{row.player}</h2>
                            <p>{row.prize}</p>
                          </article>
                        ))}
                      </div>
                    ) : <><div className="winner-medallion"><Icon name="trophy" size={42} /></div><p className="winner-caption">FÉLICITATIONS</p><h2 className="winner-name">{latest.player}</h2><p className="winner-prize"><Icon name={prizeIcon(latest.prize)} size={25} />{latest.prize}</p></> : <><GiftArt /><h2 className={`waiting-title ${busy ? 'rolling' : ''}`}>{busy ? rollingPrize || 'Un peu de magie…' : 'Dix cadeaux vous attendent.'}</h2><p className="stage-hint">{busy ? 'Les étoiles s’alignent… le suspense est à son comble !' : 'Les étoiles sont alignées. À vous de jouer !'}</p></>}
                  </div>
                </div>
              </div>
              <div className="draw-controls">
                <div className="launch-actions">
                  <button className={`button primary draw-button show-button ${autoRunning ? 'show-active' : ''}`} onClick={startShow} disabled={autoRunning || busy || exporting || !state || complete} aria-busy={autoRunning}><Icon name={complete ? 'check' : autoRunning ? 'sparkle' : 'play'} size={23} />{autoRunning ? 'Le show est en cours…' : complete ? 'Tout le monde a son cadeau !' : `Lancer le show · ≈ ${Math.ceil((state?.remainingPlayers ?? 130) / 10) * 4} s`}</button>
                </div>
                {complete && exportToken.current && <div className="projection-tools">
                  <button className="text-button" onClick={exportPdf} disabled={!state || busy || autoRunning || exporting}><Icon name="download" size={17} />{exporting ? 'Préparation du PDF…' : 'Exporter le palmarès PDF'}</button>
                </div>}
              </div>
            </section>

          </div>

        </main>
        <footer><span className="footer-stars">✦ ✧ ✦</span><p>Fait avec un soupçon de chance et beaucoup d’esprit de Noël.</p><span>LE NOËL DES CHANCEUX</span></footer>
      </div>
      <div className="sr-only" role="status">{busy ? 'Tirage en cours.' : latest ? `${state.lastDrawCount} gagnant${state.lastDrawCount > 1 ? 's' : ''} au dernier tirage. ${batchResults.map((row) => `${row.player}, ${row.prize}`).join('. ')}. ${state.remainingPlayers} participants restants.` : ''}</div>
    </>
  );
}
