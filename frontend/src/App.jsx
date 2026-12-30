import { useCallback, useEffect, useMemo, useState } from 'react';

const API_URL = (import.meta.env.VITE_API_URL || 'https://campusconnect-uv7a.onrender.com').replace(/\\/$/, '');
const REFRESH_MS = 15000;

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error('Could not reach the Campus Connect API. Check the Render deployment and CORS settings, then retry.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function readSaved(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function Icon({ type }) {
  const common = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  const paths = {
    sparkle: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/><path d="m19 15 1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2Z"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
    people: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/></>,
  };
  return <svg {...common}>{paths[type] || paths.sparkle}</svg>;
}

export default function App() {
  const [mode, setMode] = useState(readSaved('cc-mode') || 'student');
  const [studentId, setStudentId] = useState(readSaved('cc-student-id'));
  const [organizerId, setOrganizerId] = useState(readSaved('cc-organizer-id'));
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [attendees, setAttendees] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  useEffect(() => { try { localStorage.setItem('cc-mode', mode); } catch {} }, [mode]);
  useEffect(() => { try { localStorage.setItem('cc-student-id', studentId); } catch {} }, [studentId]);
  useEffect(() => { try { localStorage.setItem('cc-organizer-id', organizerId); } catch {} }, [organizerId]);

  const loadEvents = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const result = await api('/api/events');
      setEvents(Array.isArray(result.events) ? result.events : []);
      setUpdatedAt(new Date());
      setError('');
    } catch (err) { setError(err.message); }
    finally { if (!quiet) setLoading(false); }
  }, []);

  const loadRegistrations = useCallback(async () => {
    if (!studentId) { setRegistrations([]); return; }
    try {
      const result = await api(`/api/me/registrations?user_id=${encodeURIComponent(studentId)}`);
      setRegistrations(Array.isArray(result.registrations) ? result.registrations : []);
    } catch (err) { setError(err.message); }
  }, [studentId]);

  const loadAttendees = useCallback(async () => {
    if (!selectedEvent || !organizerId) { setAttendees([]); return; }
    try {
      const result = await api(`/api/events/${encodeURIComponent(selectedEvent.id)}/registrations?organizer_id=${encodeURIComponent(organizerId)}`);
      setAttendees(Array.isArray(result.registrations) ? result.registrations : []);
    } catch (err) { setAttendees([]); setError(err.message); }
  }, [organizerId, selectedEvent]);

  useEffect(() => { loadEvents(); }, [loadEvents]);
  useEffect(() => { if (mode === 'student') loadRegistrations(); }, [loadRegistrations, mode]);
  useEffect(() => { if (mode === 'organizer') loadAttendees(); }, [loadAttendees, mode]);
  useEffect(() => {
    const id = window.setInterval(() => {
      loadEvents(true);
      if (mode === 'student') loadRegistrations();
      else loadAttendees();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [loadAttendees, loadEvents, loadRegistrations, mode]);

  const registeredIds = useMemo(() => new Set(registrations.map((row) => row.event_id)), [registrations]);
  const mine = useMemo(() => events.filter((event) => event.organizer_id === organizerId), [events, organizerId]);
  const visible = useMemo(() => events.filter((event) => (event.title || '').toLowerCase().includes(search.toLowerCase())), [events, search]);

  async function register(event) {
    if (!studentId) { setError('Enter a student UUID from the users table first.'); return; }
    setBusy(event.id); setError(''); setNotice('');
    try {
      await api('/api/registrations', { method: 'POST', body: JSON.stringify({ user_id: studentId, event_id: event.id }) });
      setNotice(`You’re registered for ${event.title}.`);
      await Promise.all([loadEvents(true), loadRegistrations()]);
    } catch (err) {
      if (/capacity|full/i.test(err.message)) {
        setError('Registration capacity is full. No seats remain for this event.');
        await loadEvents(true);
      } else if (/already registered/i.test(err.message)) {
        setError('You are already registered for this event. Your list has been refreshed.');
        await loadRegistrations();
      } else setError(err.message);
    } finally { setBusy(''); }
  }

  async function deregister(row) {
    if (!row) { setError('Registration details are loading. Refresh and try again.'); return; }
    setBusy(row.event_id); setError(''); setNotice('');
    try {
      await api('/api/registrations', {
        method: 'DELETE',
        body: JSON.stringify({ user_id: studentId, event_id: row.event_id }),
      });
      setNotice(`You’re deregistered from ${row.events?.title || 'the event'}.`);
      await Promise.all([loadEvents(true), loadRegistrations()]);
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  }

  const openEvents = events.filter((event) => (event.status || '').toLowerCase() !== 'closed');
  const totalApplicants = mine.reduce((sum, event) => sum + Number(event.registered_count || 0), 0);

  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href="#top"><span className="brand-icon"><Icon type="sparkle"/></span><span>campus<span>connect</span></span></a>
      <div className="nav-caption">WORKSPACE</div>
      <button className={`nav-link ${mode === 'student' ? 'active' : ''}`} onClick={() => setMode('student')}><Icon type="people"/>Discover events</button>
      <button className={`nav-link ${mode === 'organizer' ? 'active' : ''}`} onClick={() => setMode('organizer')}><Icon type="calendar"/>Organizer studio</button>
      <div className="sidebar-note"><span className="live-dot"/> Live data sync <small>Refreshes every 15 seconds</small></div>
    </aside>

    <main className="main">
      <header className="topbar"><span>Campus <b>/</b> {mode === 'student' ? 'Discover' : 'Organizer studio'}</span><div><span className="api-status"><i className={error ? 'bad' : ''}/>{error ? 'Check API' : 'Connected'}</span><button className="refresh" onClick={() => { loadEvents(); loadRegistrations(); loadAttendees(); }} aria-label="Refresh"><Icon type="refresh"/></button><span className="avatar">{mode === 'student' ? 'S' : 'O'}</span></div></header>

      <section className="content" id="top">
        <div className="hero">
          <div><div className="eyebrow">YOUR CAMPUS, IN MOTION</div><h1>{mode === 'student' ? <>Find your <em>next thing.</em></> : <>Make it <em>happen.</em></>}</h1><p>{mode === 'student' ? 'Good people, new ideas, and events worth showing up for.' : 'Bring your campus community together, one event at a time.'}</p></div>
          <div className="switch"><button className={mode === 'student' ? 'picked' : ''} onClick={() => setMode('student')}>Student</button><button className={mode === 'organizer' ? 'picked' : ''} onClick={() => setMode('organizer')}>Organizer</button></div>
        </div>

        <div className="identity"><div className="identity-badge"><Icon type={mode === 'student' ? 'people' : 'calendar'}/></div><div><strong>{mode === 'student' ? 'Student workspace' : 'Organizer workspace'}</strong><small>Paste the matching UUID from your Supabase users table. No sign-in is enabled.</small></div><label>{mode === 'student' ? 'STUDENT UUID' : 'ORGANIZER UUID'}<input value={mode === 'student' ? studentId : organizerId} onChange={(e) => mode === 'student' ? setStudentId(e.target.value.trim()) : setOrganizerId(e.target.value.trim())} placeholder="Paste user UUID" spellCheck="false"/></label></div>

        {error && <div className="alert error"><span>{error}</span><button onClick={() => setError('')}>Dismiss</button></div>}
        {notice && <div className="alert success"><span>{notice}</span><button onClick={() => setNotice('')}>Dismiss</button></div>}

        <div className="stats">
          <div><span>{mode === 'student' ? 'EVENTS TO EXPLORE' : 'YOUR EVENTS'}</span><strong>{mode === 'student' ? events.length : (organizerId ? mine.length : '—')}</strong></div>
          <div><span>{mode === 'student' ? 'YOUR REGISTRATIONS' : 'TOTAL APPLICANTS'}</span><strong>{mode === 'student' ? registrations.length : (organizerId ? totalApplicants : '—')}</strong></div>
          <div><span>OPEN EVENTS</span><strong>{openEvents.length}</strong></div>
        </div>

        {mode === 'student' ? <>
          <div className="section-head"><div><small>THE CAMPUS CALENDAR</small><h2>Explore events</h2></div><input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search events"/></div>
          {loading ? <div className="empty">Loading campus events…</div> : visible.length ? <div className="event-grid">{visible.map((event, i) => {
            const enrolled = registeredIds.has(event.id);
            const full = event.available_seats != null && Number(event.available_seats) <= 0;
            const closed = (event.status || '').toLowerCase() === 'closed';
            return <article className="event-card" key={event.id}>
              <button className={`event-art art-${i % 4}`} onClick={() => setSelectedEvent(event)} aria-label={`View ${event.title}`}><span className="art-mark"><Icon type={i % 2 ? 'calendar' : 'sparkle'}/></span><small>CAMPUS CONNECT</small></button>
              <div className="card-body"><div className="card-title"><h3>{event.title || 'Untitled event'}</h3><span className={full || closed ? 'tag closed' : 'tag'}>{full ? 'Full' : event.status || 'Open'}</span></div>
                <p>Join your campus community and be part of something memorable.</p>
                <div className="seat-line"><span><Icon type="people"/>{full ? 'Registration capacity is full' : event.available_seats == null ? 'Open capacity' : `${event.available_seats} seats left · ${event.registered_count || 0} registered`}</span></div>
                <button className={enrolled ? 'register enrolled' : 'register'} disabled={busy === event.id || (!enrolled && (full || closed))} onClick={() => enrolled ? deregister(registrations.find((row) => row.event_id === event.id)) : register(event)}>{busy === event.id ? 'Please wait…' : enrolled ? 'Deregister' : full ? 'Capacity full' : closed ? 'Registrations closed' : 'Register'}{!enrolled && !full && !closed && <Icon type="arrow"/>}</button>
              </div>
            </article>;
          })}</div> : <div className="empty">{search ? 'No events match your search.' : 'No events are available yet.'}</div>}

          <div className="section-head registration-head"><div><small>YOUR PLANS</small><h2>My registrations <b>{registrations.length}</b></h2></div><button className="plain" onClick={loadRegistrations}>Refresh</button></div>
          {!studentId ? <div className="empty">Enter your student UUID above to see your registrations.</div> : registrations.length ? <div className="registration-list">{registrations.map((row) => <div className="registration" key={row.id}><span className="reg-icon"><Icon type="calendar"/></span><div><strong>{row.events?.title || 'Campus event'}</strong><small>Registered {row.created_at ? new Date(row.created_at).toLocaleDateString() : ''}</small></div><button className="small-danger" disabled={busy === row.event_id} onClick={() => deregister(row)}>{busy === row.event_id ? 'Removing…' : 'Deregister'}</button></div>)}</div> : <div className="empty">You haven’t registered for an event yet.</div>}
        </> : <>
          <div className="section-head"><div><small>ORGANIZER TOOLS</small><h2>Your events</h2></div><span className="info-pill">Attendee lists refresh every 15 seconds</span></div>
          <p className="organizer-note">Event create/edit/close/delete routes are not present in the current Flask API. Event management controls are omitted until those routes are available.</p>
          {!organizerId ? <div className="empty">Enter your organizer UUID above to load your events.</div> : mine.length ? <div className="organizer-grid"><div className="organizer-list">{mine.map((event) => <button key={event.id} className={selectedEvent?.id === event.id ? 'org-event selected' : 'org-event'} onClick={() => setSelectedEvent(event)}><span><Icon type="calendar"/></span><div><strong>{event.title}</strong><small>{event.available_seats == null ? 'Open capacity' : `${event.available_seats} seats left`} · {event.status || 'Open'}</small></div><b>{event.registered_count || 0}</b></button>)}</div><div className="attendees"><div className="attendee-head"><div><small>REGISTRATION LIST</small><h3>{selectedEvent?.title || 'Select an event'}</h3></div><b>{attendees.length} applicants</b></div>{selectedEvent ? attendees.length ? attendees.map((row) => <div className="attendee" key={row.id}><span>{(row.users?.email || '?').slice(0, 1).toUpperCase()}</span><div><strong>{row.users?.email || 'Student email unavailable'}</strong><small>{row.users?.role || 'Student'} · {row.created_at ? new Date(row.created_at).toLocaleString() : 'Date unavailable'}</small></div></div>) : <div className="empty">No applicants registered for this event yet.</div> : <div className="empty">Select one of your events to view registered students.</div>}</div></div> : <div className="empty">No events are associated with this organizer UUID.</div>}
        </>}

        <footer>Campus Connect <span>{updatedAt ? `Last synced ${updatedAt.toLocaleTimeString()}` : 'Connecting to API…'}</span></footer>
      </section>
    </main>

    {selectedEvent && mode === 'student' && <div className="modal-bg" onClick={() => setSelectedEvent(null)}><section className="modal" onClick={(e) => e.stopPropagation()}><button className="modal-x" onClick={() => setSelectedEvent(null)}>×</button><div className="modal-art"><Icon type="sparkle"/></div><div className="modal-content"><span className="tag">{selectedEvent.status || 'Open'}</span><h2>{selectedEvent.title}</h2><div className="modal-capacity">{selectedEvent.available_seats == null ? 'Open capacity' : `${selectedEvent.available_seats} seats left of ${selectedEvent.capacity}`} · {selectedEvent.registered_count || 0} registered</div><button className="register wide" disabled={busy === selectedEvent.id || (!registeredIds.has(selectedEvent.id) && ((selectedEvent.available_seats != null && selectedEvent.available_seats <= 0) || (selectedEvent.status || '').toLowerCase() === 'closed'))} onClick={() => registeredIds.has(selectedEvent.id) ? deregister(registrations.find((row) => row.event_id === selectedEvent.id)) : register(selectedEvent)}>{busy === selectedEvent.id ? 'Please wait…' : registeredIds.has(selectedEvent.id) ? 'Deregister from event' : selectedEvent.available_seats != null && selectedEvent.available_seats <= 0 ? 'Capacity full' : 'Register for event'}</button></div></section></div>}
  </div>;
}
