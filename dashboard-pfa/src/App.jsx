import { useEffect, useState, useRef, useCallback } from 'react'
import './App.css'

// ─── Donut Chart Component ─────────────────────────────────────────────────
function DonutChart({ high = 0, medium = 0, low = 0 }) {
  const total = high + medium + low || 1
  const r = 52
  const cx = 70
  const cy = 70
  const circumference = 2 * Math.PI * r

  const highPct = high / total
  const medPct = medium / total
  const lowPct = low / total

  const highDash = highPct * circumference
  const medDash = medPct * circumference
  const lowDash = lowPct * circumference

  const highOffset = 0
  const medOffset = -(highPct * circumference)
  const lowOffset = -((highPct + medPct) * circumference)

  return (
    <div className="donut-wrapper">
      <svg viewBox="0 0 140 140" className="donut-svg">
        <defs>
          <filter id="glow-red">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="glow-orange">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        {/* Track */}
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="14" />
        {/* LOW */}
        {lowDash > 0.5 && (
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#eab308" strokeWidth="14"
            strokeDasharray={`${lowDash} ${circumference - lowDash}`}
            strokeDashoffset={lowOffset} strokeLinecap="butt"
            style={{ transition: 'stroke-dasharray 1s ease', transformOrigin: `${cx}px ${cy}px`, transform: 'rotate(-90deg)' }} />
        )}
        {/* MEDIUM */}
        {medDash > 0.5 && (
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f97316" strokeWidth="14"
            strokeDasharray={`${medDash} ${circumference - medDash}`}
            strokeDashoffset={medOffset} strokeLinecap="butt"
            style={{ transition: 'stroke-dasharray 1s ease', transformOrigin: `${cx}px ${cy}px`, transform: 'rotate(-90deg)' }} />
        )}
        {/* HIGH */}
        {highDash > 0.5 && (
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#ef4444" strokeWidth="14"
            strokeDasharray={`${highDash} ${circumference - highDash}`}
            strokeDashoffset={highOffset} strokeLinecap="butt"
            filter="url(#glow-red)"
            style={{ transition: 'stroke-dasharray 1s ease', transformOrigin: `${cx}px ${cy}px`, transform: 'rotate(-90deg)' }} />
        )}
        {/* Center text */}
        <text x={cx} y={cy - 8} textAnchor="middle" fill="white" fontSize="22" fontWeight="700">{high + medium + low}</text>
        <text x={cx} y={cy + 14} textAnchor="middle" fill="#9ca3af" fontSize="10">alertes</text>
      </svg>
      <div className="donut-legend">
        <div className="legend-item"><span className="legend-dot high-dot"></span><span>Haute</span><strong className="text-high">{high}</strong></div>
        <div className="legend-item"><span className="legend-dot med-dot"></span><span>Moyenne</span><strong className="text-medium">{medium}</strong></div>
        <div className="legend-item"><span className="legend-dot low-dot"></span><span>Faible</span><strong className="text-low">{low}</strong></div>
      </div>
    </div>
  )
}

// ─── Sparkline Mini Chart ──────────────────────────────────────────────────
function Sparkline({ data = [], color = '#8b5cf6' }) {
  if (data.length < 2) return null
  const max = Math.max(...data, 1)
  const w = 100, h = 36
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - (v / max) * (h - 4)}`)
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="sparkline-svg" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`spark-grad-${color.replace('#','')}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.4" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2" />
      <polygon points={`0,${h} ${pts.join(' ')} ${w},${h}`}
        fill={`url(#spark-grad-${color.replace('#','')})`} />
    </svg>
  )
}

// ─── Audio ─────────────────────────────────────────────────────────────────
function playBeep() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(880, audioCtx.currentTime); // A5
    
    gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.5);
    
    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    oscillator.start();
    oscillator.stop(audioCtx.currentTime + 0.5);
  } catch (e) {
    console.error("Audio playback failed", e);
  }
}

// ─── Main App ──────────────────────────────────────────────────────────────
function App() {
  const [alerts, setAlerts] = useState([])
  const [toasts, setToasts] = useState([])
  const [stats, setStats] = useState({
    total_alerts: 0,
    severity_counts: { high: 0, medium: 0, low: 0 },
    top_signatures: [],
    timeline: []
  })
  const [wsConnected, setWsConnected] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [selectedAlert, setSelectedAlert] = useState(null)
  const [isActionsExpanded, setIsActionsExpanded] = useState(false)
  const [hoveredPoint, setHoveredPoint] = useState(null)
  const [manualTitle, setManualTitle] = useState('')
  const [manualBody, setManualBody] = useState('')
  const [manualToken, setManualToken] = useState('')
  const [manualStatus, setManualStatus] = useState(null)
  const [simulating, setSimulating] = useState(false)
  const [simMessage, setSimMessage] = useState('')
  const [lastAlertTime, setLastAlertTime] = useState(null)
  const [alertsPerMin, setAlertsPerMin] = useState(0)

  const wsRef = useRef(null)
  const newAlertIdsRef = useRef(new Set())
  const alertTimesRef = useRef([])

  const API_HOST = window.location.hostname
  const HTTP_BASE = `http://${API_HOST}:4000`
  const WS_BASE = `ws://${API_HOST}:4000`

  const loadData = useCallback(async () => {
    try {
      const [resAlerts, resStats] = await Promise.all([
        fetch(`${HTTP_BASE}/api/alerts?limit=100`),
        fetch(`${HTTP_BASE}/api/stats`)
      ])
      if (resAlerts.ok) setAlerts(await resAlerts.json())
      if (resStats.ok) setStats(await resStats.json())
    } catch (err) {
      console.error('Erreur chargement:', err)
    }
  }, [HTTP_BASE])

  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000)
  }, [])

  useEffect(() => {
    loadData()

    fetch(`${HTTP_BASE}/token`).then(r => r.ok ? r.json() : null).then(p => {
      if (p?.token) setManualToken(p.token)
    }).catch(() => {})

    let reconnectInterval
    const connectWS = () => {
      const ws = new WebSocket(`${WS_BASE}/ws`)
      wsRef.current = ws
      ws.onopen = () => { 
        setWsConnected(true); 
        if (reconnectInterval) clearInterval(reconnectInterval);
        addToast("Backend reconnecté avec succès", "success");
      }
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          if (msg.type === 'new_alert') {
            const a = msg.data
            newAlertIdsRef.current.add(a.id)
            setTimeout(() => newAlertIdsRef.current.delete(a.id), 4000)
            setAlerts(prev => [a, ...prev.slice(0, 99)])
            setLastAlertTime(new Date())
            // track rate
            const now = Date.now()
            alertTimesRef.current = [...alertTimesRef.current.filter(t => now - t < 60000), now]
            setAlertsPerMin(alertTimesRef.current.length)
            loadData()

            if (a.severity === 1) {
              playBeep();
              addToast(`Alerte Critique (HIGH): ${a.signature}`, 'error');
            }
          }
        } catch {}
      }
      ws.onclose = () => {
        if (wsConnected) {
          addToast("Connexion au backend perdue", "error");
        }
        setWsConnected(false)
        wsRef.current = null
        if (!reconnectInterval) reconnectInterval = setInterval(connectWS, 3000)
      }
      ws.onerror = () => ws.close()
    }
    connectWS()
    return () => {
      if (wsRef.current) wsRef.current.close()
      if (reconnectInterval) clearInterval(reconnectInterval)
    }
  }, [])

  async function sendNotification(e) {
    e.preventDefault()
    setManualStatus('Envoi en cours...')
    try {
      const res = await fetch(`${HTTP_BASE}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: manualTitle, body: manualBody, token: manualToken }),
      })
      if (!res.ok) throw new Error(await res.text())
      setManualStatus('✅ Notification envoyée !')
      setManualTitle(''); setManualBody('')
    } catch (err) {
      setManualStatus('❌ Erreur : ' + (err.message || err))
    }
    setTimeout(() => setManualStatus(null), 4000)
  }

  async function triggerSimulatedAlert(severity) {
    setSimulating(true)
    setSimMessage('Génération en cours...')
    const sigs = {
      1: [
        { sig: 'ET WEB_SPECIFIC_APPS Drupal SQL Injection', cat: 'Web Application Attack' },
        { sig: 'ET MALWARE Suspicious Executable Download', cat: 'A Network Trojan was Detected' },
        { sig: 'ET EXPLOIT Realtek SDK Remote Code Execution', cat: 'Attempted Administrator Privilege Gain' }
      ],
      2: [
        { sig: 'ET SCAN SSH Brute Force Attempt', cat: 'Attempted User Privilege Gain' },
        { sig: 'ET POLICY Cryptomining Activity Detected', cat: 'Suspicious Activity' },
        { sig: 'ET SHELLCODE Common reverse shell signature', cat: 'Executable Code Detected' }
      ],
      3: [{ sig: 'ET DNS Query for Suspicious TLD (.onion)', cat: 'Potentially Bad Traffic' }]
    }
    const pick = sigs[severity][Math.floor(Math.random() * sigs[severity].length)]
    try {
      const res = await fetch(`${HTTP_BASE}/api/send-test-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signature: pick.sig,
          src_ip: severity === 1 ? '185.190.140.23' : '192.168.1.50',
          dest_ip: '192.168.1.17',
          severity, category: pick.cat, proto: 'TCP'
        })
      })
      setSimMessage(res.ok ? '✅ Alerte simulée injectée !' : '❌ Échec de simulation')
    } catch {
      setSimMessage('❌ Erreur de connexion backend')
    } finally {
      setSimulating(false)
      setTimeout(() => setSimMessage(''), 3000)
    }
  }

  // Filtered alerts
  const filteredAlerts = alerts.filter(a => {
    const q = searchQuery.toLowerCase()
    const matchSearch = !q || a.signature?.toLowerCase().includes(q) || a.src_ip?.includes(q) || a.dest_ip?.includes(q) || a.category?.toLowerCase().includes(q)
    const matchSev = severityFilter === 'all' || String(a.severity) === severityFilter
    return matchSearch && matchSev
  })

  // Timeline chart data
  const timeline = stats.timeline || []
  const maxVal = Math.max(...timeline.map(d => d.count), 1)
  const W = 560, H = 160, padX = 36, padY = 16

  const chartPoints = timeline.map((d, i) => ({
    x: padX + (i / Math.max(timeline.length - 1, 1)) * (W - padX - 10),
    y: H - padY - (d.count / maxVal) * (H - 2 * padY),
    data: d
  }))
  const linePath = chartPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
  const areaPath = chartPoints.length > 0
    ? `${linePath} L ${chartPoints[chartPoints.length - 1].x} ${H - padY} L ${chartPoints[0].x} ${H - padY} Z`
    : ''

  // Sparkline data (last 20 points)
  const sparkData = timeline.slice(-20).map(d => d.count)

  const formatTime = ts => {
    if (!ts) return ''
    try { return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }
    catch { return ts }
  }
  const formatDate = ts => {
    if (!ts) return ''
    try { return new Date(ts).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) }
    catch { return '' }
  }
  const timeAgo = ts => {
    if (!ts) return ''
    const s = Math.floor((Date.now() - new Date(ts)) / 1000)
    if (s < 60) return `il y a ${s}s`
    if (s < 3600) return `il y a ${Math.floor(s / 60)}min`
    return `il y a ${Math.floor(s / 3600)}h`
  }

  const { high, medium, low } = stats.severity_counts

  return (
    <div className="app-root dark-theme">

      {/* ── HEADER ── */}
      <header className="dashboard-header">
        <div className="branding">
          <div className="shield-icon">
            <svg viewBox="0 0 24 24" width="28" height="28" stroke="currentColor" strokeWidth="2.5" fill="none">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <div>
            <h1 id="main-title">AEGIS</h1>
            <p className="subtitle">Console IDS Suricata &amp; Monitoring en Temps Réel</p>
          </div>
        </div>
        <div className="header-right">
          {lastAlertTime && (
            <div className="last-alert-badge">
              <span className="pulse-dot red-pulse"></span>
              <span>Dernière alerte : {timeAgo(lastAlertTime)}</span>
            </div>
          )}
          <div className={`connection-badge ${wsConnected ? 'connected' : 'disconnected'}`}>
            <span className={`status-dot ${wsConnected ? 'connected' : 'disconnected'}`}></span>
            <span>{wsConnected ? 'Backend Connecté' : 'Reconnexion...'}</span>
          </div>
        </div>
      </header>

      {/* ── KPI CARDS ── */}
      <section className="kpi-grid">
        {/* Total */}
        <div className="kpi-card kpi-total">
          <div className="kpi-top">
            <span className="kpi-label">Total Alertes</span>
            <svg className="kpi-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
              <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
          </div>
          <div className="kpi-value">{stats.total_alerts.toLocaleString()}</div>
          <Sparkline data={sparkData} color="#8b5cf6" />
          <div className="kpi-footer">Depuis le début de la surveillance</div>
        </div>

        {/* Taux/min */}
        <div className="kpi-card kpi-rate">
          <div className="kpi-top">
            <span className="kpi-label">Alertes / min</span>
            <svg className="kpi-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div className="kpi-value kpi-rate-val">{alertsPerMin}</div>
          <div className="kpi-footer">Flux en temps réel (60s glissantes)</div>
        </div>

        {/* HIGH */}
        <div className="kpi-card kpi-high" onClick={() => setSeverityFilter(severityFilter === '1' ? 'all' : '1')}>
          <div className="kpi-top">
            <span className="kpi-label">Sévérité Haute</span>
            <span className="badge high-badge">HIGH</span>
          </div>
          <div className="kpi-value text-high">{high}</div>
          <div className="kpi-bar"><div className="kpi-bar-fill high-fill" style={{ width: `${stats.total_alerts ? (high / stats.total_alerts) * 100 : 0}%` }}></div></div>
          <div className="kpi-footer">Actions requises immédiatement</div>
        </div>

        {/* MEDIUM */}
        <div className="kpi-card kpi-med" onClick={() => setSeverityFilter(severityFilter === '2' ? 'all' : '2')}>
          <div className="kpi-top">
            <span className="kpi-label">Sévérité Moyenne</span>
            <span className="badge med-badge">MED</span>
          </div>
          <div className="kpi-value text-medium">{medium}</div>
          <div className="kpi-bar"><div className="kpi-bar-fill med-fill" style={{ width: `${stats.total_alerts ? (medium / stats.total_alerts) * 100 : 0}%` }}></div></div>
          <div className="kpi-footer">Activités anormales détectées</div>
        </div>

        {/* LOW */}
        <div className="kpi-card kpi-low" onClick={() => setSeverityFilter(severityFilter === '3' ? 'all' : '3')}>
          <div className="kpi-top">
            <span className="kpi-label">Sévérité Faible</span>
            <span className="badge low-badge">LOW</span>
          </div>
          <div className="kpi-value text-low">{low}</div>
          <div className="kpi-bar"><div className="kpi-bar-fill low-fill" style={{ width: `${stats.total_alerts ? (low / stats.total_alerts) * 100 : 0}%` }}></div></div>
          <div className="kpi-footer">Évènements de routine / scans</div>
        </div>
      </section>

      {/* ── CHARTS ── */}
      <section className="charts-grid">

        {/* Timeline */}
        <div className="chart-card timeline-card">
          <div className="chart-header">
            <h2>📈 Activité Réseau</h2>
            <span className="chart-sub">Alertes par minute (60 derniers points)</span>
          </div>
          {timeline.length === 0 ? (
            <div className="empty-chart">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
              <span>En attente de trafic...</span>
            </div>
          ) : (
            <div className="svg-container">
              <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart">
                <defs>
                  <linearGradient id="timelineGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.5" />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {/* Grid lines */}
                {[0.25, 0.5, 0.75, 1].map((f, i) => (
                  <line key={i} x1={padX} y1={padY + (1 - f) * (H - 2 * padY)}
                    x2={W - 6} y2={padY + (1 - f) * (H - 2 * padY)}
                    stroke="rgba(255,255,255,0.05)" strokeDasharray="4,4" />
                ))}
                {/* Y-axis labels */}
                {[0, 0.5, 1].map((f, i) => (
                  <text key={i} x={padX - 6} y={H - padY - f * (H - 2 * padY) + 4}
                    textAnchor="end" className="chart-label">{Math.round(maxVal * f)}</text>
                ))}
                {/* Area */}
                {areaPath && <path d={areaPath} fill="url(#timelineGrad)" />}
                {/* Line */}
                {linePath && <path d={linePath} fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeLinejoin="round" />}
                {/* Points */}
                {chartPoints.map((p, i) => (
                  <circle key={i} cx={p.x} cy={p.y}
                    r={hoveredPoint === i ? 6 : 3}
                    fill={hoveredPoint === i ? '#fff' : '#a78bfa'}
                    stroke="#8b5cf6" strokeWidth="2"
                    onMouseEnter={() => setHoveredPoint(i)}
                    onMouseLeave={() => setHoveredPoint(null)}
                    style={{ cursor: 'pointer', transition: 'r 0.15s, fill 0.15s' }} />
                ))}
              </svg>
              {hoveredPoint !== null && chartPoints[hoveredPoint] && (
                <div className="chart-tooltip" style={{
                  position: 'absolute',
                  left: `${(chartPoints[hoveredPoint].x / W) * 100}%`,
                  top: `${(chartPoints[hoveredPoint].y / H) * 100 - 20}%`,
                  transform: 'translateX(-50%)'
                }}>
                  <span className="tooltip-time">{chartPoints[hoveredPoint].data.minute?.split('T')[1] || chartPoints[hoveredPoint].data.minute}</span>
                  <span className="tooltip-value">{chartPoints[hoveredPoint].data.count} alertes</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Donut + Top signatures */}
        <div className="charts-right">

          {/* Donut */}
          <div className="chart-card donut-card">
            <div className="chart-header">
              <h2>🎯 Répartition</h2>
            </div>
            <DonutChart high={high} medium={medium} low={low} />
          </div>

          {/* Top signatures */}
          <div className="chart-card sigs-card">
            <div className="chart-header">
              <h2>🔥 Top Signatures</h2>
            </div>
            <div className="bar-list">
              {stats.top_signatures.length === 0 ? (
                <div className="empty-chart" style={{ height: 80 }}>Aucune signature détectée</div>
              ) : stats.top_signatures.map((item, i) => {
                const maxC = Math.max(...stats.top_signatures.map(s => s.count), 1)
                const pct = (item.count / maxC) * 100
                const colors = ['#ef4444', '#f97316', '#eab308', '#8b5cf6', '#3b82f6']
                return (
                  <div key={i} className="bar-row">
                    <div className="bar-info">
                      <span className="bar-rank">#{i + 1}</span>
                      <span className="bar-name">{item.signature}</span>
                      <span className="bar-count">{item.count}</span>
                    </div>
                    <div className="bar-container">
                      <div className="bar-fill" style={{ width: `${pct}%`, background: colors[i] }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ── ACTIONS ── */}
      <section className="actions-section">
        <div className="section-header-toggle" onClick={() => setIsActionsExpanded(!isActionsExpanded)}>
          <h2>🛠️ Simulateur &amp; Test Push Notifications</h2>
          <button className="collapse-btn">{isActionsExpanded ? '▲ Masquer' : '▼ Afficher'}</button>
        </div>
        {isActionsExpanded && (
          <div className="actions-container">
            <div className="control-box">
              <h3>⚡ Injecter une Alerte IDS</h3>
              <p>Simule une alerte réelle dans la base de données et déclenche une notification push.</p>
              <div className="sim-buttons">
                <button className="btn-sim high-btn" disabled={simulating} onClick={() => triggerSimulatedAlert(1)}>
                  <span>🔴</span> Critique (HIGH) — Injection SQL / RCE
                </button>
                <button className="btn-sim med-btn" disabled={simulating} onClick={() => triggerSimulatedAlert(2)}>
                  <span>🟠</span> Moyenne (MED) — Brute Force / Cryptomining
                </button>
                <button className="btn-sim low-btn" disabled={simulating} onClick={() => triggerSimulatedAlert(3)}>
                  <span>🟡</span> Faible (LOW) — Scan .onion / DNS suspect
                </button>
              </div>
              {simMessage && <div className="sim-status">{simMessage}</div>}
            </div>
            <form className="notif-form" onSubmit={sendNotification}>
              <h3>📱 Test Push Notification FCM</h3>
              <div className="form-grid">
                <label>Titre <input required value={manualTitle} onChange={e => setManualTitle(e.target.value)} placeholder="Ex: SSH Brute Force Détecté" /></label>
                <label>Corps <input required value={manualBody} onChange={e => setManualBody(e.target.value)} placeholder="Ex: 192.168.1.50 → 192.168.1.17" /></label>
              </div>
              <label>Token Firebase (chargé auto)
                <input value={manualToken} onChange={e => setManualToken(e.target.value)} placeholder="Token FCM..." />
              </label>
              <div className="form-footer">
                <button type="submit" className="submit-btn">Envoyer la notification</button>
                {manualStatus && <div className="manual-status">{manualStatus}</div>}
              </div>
            </form>
          </div>
        )}
      </section>

      {/* ── ALERT LOG TABLE ── */}
      <section className="logs-section">
        <div className="logs-header">
          <div>
            <h2>📋 Journal des Alertes</h2>
            <p className="logs-sub">{filteredAlerts.length} résultat(s) affiché(s)</p>
          </div>
          <div className="filters-bar">
            <div className="search-wrapper">
              <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
              <input type="text" placeholder="IP, signature, catégorie..." className="search-input"
                value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            </div>
            <select className="severity-select" value={severityFilter} onChange={e => setSeverityFilter(e.target.value)}>
              <option value="all">Toutes sévérités</option>
              <option value="1">🔴 Haute (1)</option>
              <option value="2">🟠 Moyenne (2)</option>
              <option value="3">🟡 Faible (3)</option>
            </select>
            {severityFilter !== 'all' && (
              <button className="clear-filter-btn" onClick={() => setSeverityFilter('all')}>✕ Effacer filtre</button>
            )}
          </div>
        </div>

        <div className="table-responsive">
          <table className="alerts-table">
            <thead>
              <tr>
                <th>Horodatage</th>
                <th>IP Source</th>
                <th>IP Destination</th>
                <th>Ports</th>
                <th>Proto</th>
                <th>Signature / Menace</th>
                <th>Sévérité</th>
                <th>GeoIP</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filteredAlerts.length === 0 ? (
                <tr><td colSpan="9" className="no-records">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  <span>Aucune alerte correspondante</span>
                </td></tr>
              ) : filteredAlerts.map(alert => {
                const isNew = newAlertIdsRef.current.has(alert.id)
                const sevClass = alert.severity === 1 ? 'row-high' : alert.severity === 2 ? 'row-med' : 'row-low'
                return (
                  <tr key={alert.id} className={`${isNew ? 'new-alert-row' : ''} ${sevClass}`}>
                    <td className="col-time">
                      <span className="time-main">{formatTime(alert.timestamp)}</span>
                      <span className="time-date">{formatDate(alert.timestamp)}</span>
                    </td>
                    <td className="font-mono col-ip">
                      {alert.src_ip || <span className="null-val">—</span>}
                    </td>
                    <td className="font-mono col-ip">
                      {alert.dest_ip || <span className="null-val">—</span>}
                    </td>
                    <td className="font-mono col-ports">
                      {alert.src_port != null ? `${alert.src_port} → ${alert.dest_port}` : '—'}
                    </td>
                    <td><span className="proto-badge">{alert.proto || '?'}</span></td>
                    <td className="col-sig">
                      <span className="sig-name">{alert.signature || 'Inconnu'}</span>
                      <span className="sig-cat">{alert.category}</span>
                    </td>
                    <td>
                      <span className={`badge ${alert.severity === 1 ? 'high-badge' : alert.severity === 2 ? 'med-badge' : 'low-badge'}`}>
                        {alert.severity === 1 ? '🔴 HIGH' : alert.severity === 2 ? '🟠 MED' : '🟡 LOW'}
                      </span>
                    </td>
                    <td>
                      {alert.country && alert.country !== 'Unknown' && alert.country !== 'Private Network' ? (
                        <span className="geo-pill">🌍 {alert.city && alert.city !== 'Unknown' ? `${alert.city}, ` : ''}{alert.country}</span>
                      ) : alert.country === 'Private Network' ? (
                        <span className="geo-pill local">🏠 Réseau Local</span>
                      ) : (
                        <span className="geo-pill empty">—</span>
                      )}
                    </td>
                    <td>
                      <button className="details-btn" onClick={() => setSelectedAlert(alert)}>
                        Inspecter
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── MODAL ── */}
      {selectedAlert && (
        <div className="modal-backdrop" onClick={() => setSelectedAlert(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Alerte #{selectedAlert.id}</h2>
                <p className="modal-sig">{selectedAlert.signature}</p>
              </div>
              <button className="close-modal" onClick={() => setSelectedAlert(null)}>✕</button>
            </div>
            <div className="modal-meta">
              <div className="meta-row">
                <span className="meta-key">Horodatage</span>
                <span className="meta-val">{selectedAlert.timestamp}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Source</span>
                <span className="meta-val font-mono">{selectedAlert.src_ip || '—'}:{selectedAlert.src_port || '?'}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Destination</span>
                <span className="meta-val font-mono">{selectedAlert.dest_ip || '—'}:{selectedAlert.dest_port || '?'}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Protocole</span>
                <span className="meta-val"><span className="proto-badge">{selectedAlert.proto}</span></span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Catégorie</span>
                <span className="meta-val">{selectedAlert.category || '—'}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Sévérité</span>
                <span className="meta-val">
                  <span className={`badge ${selectedAlert.severity === 1 ? 'high-badge' : selectedAlert.severity === 2 ? 'med-badge' : 'low-badge'}`}>
                    {selectedAlert.severity === 1 ? 'HIGH' : selectedAlert.severity === 2 ? 'MEDIUM' : 'LOW'} ({selectedAlert.severity})
                  </span>
                </span>
              </div>
              <div className="meta-row">
                <span className="meta-key">GeoIP</span>
                <span className="meta-val">{selectedAlert.country || '—'} {selectedAlert.city && selectedAlert.city !== 'Unknown' ? `/ ${selectedAlert.city}` : ''}</span>
              </div>
            </div>
            <div className="modal-body">
              <div className="code-label">Données brutes JSON</div>
              <pre className="code-block">{JSON.stringify(selectedAlert, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}

      {/* ── TOASTS ── */}
      <div style={{ position: 'fixed', bottom: 24, right: 24, display: 'flex', flexDirection: 'column', gap: 12, zIndex: 9999 }}>
        {toasts.map(t => (
          <div key={t.id} style={{
            background: 'var(--bg-card)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
            border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '12px 20px',
            color: 'var(--text-1)', fontSize: 13, boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
            borderLeft: `3px solid ${t.type === 'error' ? 'var(--high)' : t.type === 'success' ? 'var(--green)' : 'var(--accent)'}`,
            display: 'flex', alignItems: 'center', gap: 10
          }}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  )
}

export default App
