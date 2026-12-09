import CopyResourceLink from '../../components/chat/CopyResourceLink.jsx';
import { socket } from '../../lib/socket.js';
import { useState, useEffect, useCallback } from 'react';
import { useParams, useOutletContext, Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../../components/Avatar.jsx';
import RsvpMenu from '../../components/plans/RsvpMenu.jsx';
import EditPlanModal from '../../components/plans/EditPlanModal.jsx';
import PlanDiscussion from '../../components/plans/PlanDiscussion.jsx';
import CheckInButton from '../../components/tools/CheckInButton.jsx';
import SplitCostsPlanBlock from '../../components/tools/SplitCostsPlanBlock.jsx';
import SignupsPlanBlock from '../../components/tools/SignupsPlanBlock.jsx';
import RidesPlanBlock from '../../components/tools/RidesPlanBlock.jsx';
import { typeLabel, formatDate, formatTimeRange, relativeLabel } from '../../lib/plans.js';
import '../../styles/hive-plans.css';
import '../../styles/hive-plan-detail.css';

export default function PlanDetailPage() {
  const { id: hiveId, postId } = useParams();
  const ctx = useOutletContext() ?? {};
  const { user } = useAuth();
  const viewerId = user?.userId;
  const isOwner = !!ctx.isOwner;
  const hiveTools = ctx.hiveTools ?? [];

  const [plan, setPlan] = useState(null);
  const [attendees, setAttendees] = useState(null);
  const [error, setError] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [actionError, setActionError] = useState(null);

  const load = useCallback(() => {
    api.get(`/api/hives/${hiveId}/plans/${postId}`)
      .then(d => setPlan(d.plan))
      .catch(e => setError(e?.status === 403 ? 'You must be a member of this Hive.' : e?.status === 404 ? 'Plan not found.' : 'Could not load this plan.'));
    api.get(`/api/events/${postId}/attendees`).then(setAttendees).catch(() => {});
  }, [hiveId, postId]);
  useEffect(() => {
    load();
    const onUpdate = update => { if (update.hive_id === hiveId && update.post_id === postId) load(); };
    socket.on('plan_rsvp_updated', onUpdate);
    socket.on('plan_resource_updated', onUpdate);
    return () => {
      socket.off('plan_rsvp_updated', onUpdate);
      socket.off('plan_resource_updated', onUpdate);
    };
  }, [load, hiveId, postId]);

  async function onRsvp(status) {
    const prev = plan;
    setPlan(p => p && { ...p, viewer_rsvp: status });
    try {
      const r = await api.post(`/api/events/${postId}/rsvp`, { status: status ?? 'clear' });
      setPlan(p => p && { ...p, viewer_rsvp: r.status, going_count: r.goingCount, maybe_count: r.maybeCount, not_going_count: r.notGoingCount });
      load();
      return r;
    } catch (e) {
      setPlan(prev);
      setActionError(e?.data?.error ?? 'Could not update your RSVP.');
      setTimeout(() => setActionError(null), 5000);
      return null;
    }
  }

  async function goingToAll() {
    if (!plan?.series) return;
    try {
      await api.post(`/api/hives/${hiveId}/plans/${postId}/rsvp-series`);
      load();
    } catch (e) {
      setActionError(e?.data?.error ?? 'Could not RSVP to the series.');
    }
  }

  async function cancel(scope) {
    setActionError(null);
    try {
      await api.post(`/api/hives/${hiveId}/plans/${postId}/cancel`, { scope });
      setCancelOpen(false);
      load();
    } catch (e) {
      setActionError(e?.data?.error ?? 'Could not cancel this plan.');
    }
  }

  if (error) {
    return (
      <div className="pd-page">
        <p className="pd-error">{error}</p>
        <Link to={`/hive/${hiveId}/events`} className="pd-back">← Back to Plans</Link>
      </div>
    );
  }
  if (!plan) return <div className="pd-page"><div className="pd-skel" /></div>;

  const cover = plan.media_url;
  // 'both'-scope tools (split_costs, signups) attach to individual plans
  // too, alongside their hub presence — not just 'plan'-scope ones (checkins).
  const planTools = hiveTools.filter(t => t.enabled && (t.scope === 'plan' || t.scope === 'both'));
  const canHostCheckIn = isOwner || plan.host?.user_id === viewerId;
  const canCreateTool = isOwner || !!ctx.canPost;

  return (
    <div className="pd-page">
      <Link to={`/hive/${hiveId}/events`} className="pd-back">← Plans</Link>

      {plan.cancelled_at && (
        <div className="pd-cancelled-banner">This plan was cancelled.</div>
      )}

      <div className={`pd-hero${cover ? '' : ' pd-hero--nocover'}`} style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
        <div className="pd-hero-scrim" />
        <div className="pd-hero-body">
          {plan.series && (
            <span className="pd-series-chip">Repeats {plan.series.rule === 'weekly' ? 'weekly' : plan.series.rule === 'biweekly' ? 'every 2 weeks' : 'monthly'} · {plan.series.index} of {plan.series.count}</span>
          )}
          <h1 className="pd-hero-title">{plan.headline}</h1>
          <CopyResourceLink path={'/hive/' + hiveId + '/events/' + postId} className="pd-action-btn" />
          <div className="pd-hero-meta">
            <span>🗓 {formatDate(plan.event_at)}</span>
            <span>🕐 {formatTimeRange(plan.event_at, plan.event_end_at)}</span>
            {plan.event_location && <span>📍 {plan.event_location}</span>}
            <span>🏷 {typeLabel(plan.plan_type)}</span>
            <span>{relativeLabel(plan.event_at, plan.is_live)}</span>
          </div>
          <div className="pd-hero-host">
            <Avatar name={plan.host?.full_name} src={plan.host?.profile_photo_url} size={34} />
            <span>Hosted by {plan.host?.full_name ?? 'a member'}</span>
          </div>
          {plan.body && <p className="pd-hero-desc">{plan.body}</p>}

          <div className="pd-hero-actions">
            {plan.chat_source && <Link className="pd-going-all-btn"
              to={`/hive/${hiveId}/chat/${plan.chat_source.channel_id}?message=${plan.chat_source.message_id}`}>View original message</Link>}
            {!plan.cancelled_at && <RsvpMenu value={plan.viewer_rsvp} onChange={onRsvp} />}
            {plan.series && !plan.cancelled_at && (
              <button type="button" className="pd-going-all-btn" onClick={goingToAll}>Going to all</button>
            )}
            {isOwner && !plan.cancelled_at && (
              <div className="pd-menu-wrap">
                <button type="button" className="pd-menu-btn" onClick={() => setMenuOpen(o => !o)} aria-haspopup="menu" aria-expanded={menuOpen}>⋯</button>
                {menuOpen && (
                  <div className="pd-menu">
                    <button type="button" onClick={() => { setMenuOpen(false); setEditOpen(true); }}>Edit</button>
                    <button type="button" className="pd-menu-danger" onClick={() => { setMenuOpen(false); setCancelOpen(true); }}>Cancel plan</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {actionError && <p className="pd-error">{actionError}</p>}

      <div className="pd-layout">
        <div className="pd-main">
          {attendees && (
            <div className="pd-attendees">
              {['going', 'maybe', 'not_going'].map(key => (
                attendees[key].length > 0 && (
                  <div key={key} className="pd-attendee-group">
                    <div className="pd-attendee-label">
                      {key === 'going' ? 'Going' : key === 'maybe' ? 'Maybe' : "Can't go"} ({attendees[key].length})
                      {attendees.outside[key] > 0 && ` +${attendees.outside[key]} outside the Hive`}
                    </div>
                    <div className="pd-attendee-row">
                      {attendees[key].map(p => (
                        <Link key={p.user_id} to={p.user_id === viewerId ? '/profile' : `/profile/${p.user_id}`} className="pd-attendee" title={p.full_name}>
                          <Avatar name={p.full_name} src={p.profile_photo_url} size={30} />
                        </Link>
                      ))}
                    </div>
                  </div>
                )
              ))}
            </div>
          )}

          <PlanDiscussion postId={postId} />
        </div>

        {planTools.length > 0 && (
          <aside className="pd-tools-stack">
            {planTools.map(t => (
              <div key={t.key}>
                {t.key === 'checkins' && (
                  <CheckInButton hiveId={hiveId} postId={postId} canHostCheckIn={canHostCheckIn} />
                )}
                {t.key === 'split_costs' && (
                  <SplitCostsPlanBlock hiveId={hiveId} postId={postId} canCreate={canCreateTool} />
                )}
                {t.key === 'signups' && (
                  <SignupsPlanBlock hiveId={hiveId} postId={postId} canCreate={canCreateTool} />
                )}
                {t.key === 'rides' && (
                  <RidesPlanBlock hiveId={hiveId} postId={postId} viewerRsvp={plan.viewer_rsvp} />
                )}
              </div>
            ))}
          </aside>
        )}
      </div>

      {editOpen && (
        <EditPlanModal hiveId={hiveId} plan={plan} onClose={() => setEditOpen(false)}
                       onSaved={updated => { setPlan(updated); setEditOpen(false); }} />
      )}

      {cancelOpen && (
        <>
          <div className="plans-scrim" onClick={() => setCancelOpen(false)} />
          <div className="pd-cancel-modal" role="dialog" aria-modal="true" aria-label="Cancel plan">
            <h3>Cancel this plan?</h3>
            <p>Everyone who RSVP'd Going or Maybe will be notified.</p>
            <div className="pd-cancel-actions">
              <button type="button" className="plans-btn-ghost" onClick={() => setCancelOpen(false)}>Never mind</button>
              <button type="button" className="pd-cancel-btn" onClick={() => cancel('this')}>Cancel this plan</button>
              {plan.series && (
                <button type="button" className="pd-cancel-btn" onClick={() => cancel('future')}>Cancel this and all future plans</button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
