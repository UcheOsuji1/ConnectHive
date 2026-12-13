// Design B (Prompt 109): shared pieces of the Hive discovery card family
// (Find Your Hive "Might suit you" and Hive Discovery). Every part renders
// only real data: no cover means the branded honeycomb fallback, no logo
// means initials, and a collab section with nothing in it renders nothing.
import HoneycombBg from '../HoneycombBg.jsx';
import '../../styles/hive-card.css';

function initials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
}

// Cover strip: the owner's cover photo (banner_url) when there is one,
// otherwise the branded fallback. The logo sits on its lower edge and the
// match score on its upper-right corner.
export function HiveCardCover({ hive, score, scoreLabel = 'match' }) {
  const rounded = Number.isFinite(Number(score)) ? Math.round(Number(score)) : null;
  return (
    <div className="thc-cover">
      {hive.banner_url
        ? <img className="thc-cover-img" src={hive.banner_url} alt="" loading="lazy" />
        : <span className="thc-cover-fallback" aria-hidden="true"><HoneycombBg className="thc-cover-hc" id={`thc-hc-${hive.hive_id}`} /></span>}
      {rounded !== null && (
        <span className="thc-score">{rounded}% {scoreLabel}</span>
      )}
      <span className="thc-logo" aria-hidden="true">
        {hive.logo_url ? <img src={hive.logo_url} alt="" loading="lazy" /> : initials(hive.hive_name)}
      </span>
    </div>
  );
}

// Workbench previews for Project and Professional Hives, from the `collab`
// object the match and suggestion endpoints build (buildCollabCardData in
// hivesController.js). `compact` caps roles and skills for the smaller
// "Might suit you" card; Discovery shows the full set the server sent.
export function HiveCollabPreview({ collab, compact = false }) {
  if (!collab) return null;
  const label = k => collab.labels?.[k] ?? k;
  const roleCap = compact ? 2 : 6;
  const skillCap = compact ? 3 : 6;

  const isProject = 'openRoles' in collab;
  const roles = isProject ? (collab.openRoles ?? []) : [];
  const shownRoles = roles.slice(0, roleCap);
  const hiddenRoles = (collab.openRolesCount ?? roles.length) - shownRoles.length;
  const skills = isProject ? (collab.skillsNeeded ?? []) : [];
  const shownSkills = skills.slice(0, skillCap);
  const hiddenSkills = (collab.skillsNeededCount ?? skills.length) - shownSkills.length;
  const stage = isProject ? label(collab.stage) : null;
  const time = isProject ? label(collab.commitment) : null;
  const offers = isProject && collab.compensation?.length > 0 ? collab.compensation.map(label).join(' · ') : null;

  const isPro = 'industries' in collab;
  const industries = isPro ? (collab.industries ?? []) : [];
  const stages = isPro ? (collab.careerStages ?? []) : [];
  const scope = isPro && collab.audienceScope ? label(collab.audienceScope) : null;

  const hasProject = shownRoles.length > 0 || shownSkills.length > 0 || (collab.stage && stage) || (collab.commitment && time) || offers;
  const hasPro = industries.length > 0 || stages.length > 0 || scope;
  if (!hasProject && !hasPro) return null;

  return (
    <div className="thc-collab">
      {shownRoles.length > 0 && (
        <div className="thc-collab-sec">
          <div className="thc-sec-label">
            Open roles{collab.totalOpen > 0 && <span className="thc-sec-count"> · {collab.totalOpen} spot{collab.totalOpen === 1 ? '' : 's'} open</span>}
          </div>
          <div className="thc-roles">
            {shownRoles.map(role => {
              const best = collab.bestRole?.role_id === role.role_id;
              return (
                <span key={role.role_id} className={`thc-role${best ? ' thc-role--best' : ''}`}>
                  {best && <span className="thc-role-fit">Your fit</span>}
                  <b>{role.title}</b>
                  <span className="thc-role-open">· {role.open} open</span>
                </span>
              );
            })}
            {hiddenRoles > 0 && <span className="thc-role thc-role--more">+{hiddenRoles} more</span>}
          </div>
        </div>
      )}
      {shownSkills.length > 0 && (
        <div className="thc-collab-sec">
          <div className="thc-sec-label">Skills needed</div>
          <div className="thc-skills">
            {shownSkills.map(skill => <span key={skill} className="thc-skill">{skill}</span>)}
            {hiddenSkills > 0 && <span className="thc-skill thc-skill--more">+{hiddenSkills}</span>}
          </div>
        </div>
      )}
      {(offers || (collab.stage && stage) || (collab.commitment && time)) && (
        <dl className="thc-facts">
          {offers && <div className="thc-fact"><dt>Offers</dt><dd>{offers}</dd></div>}
          {collab.stage && stage && <div className="thc-fact"><dt>Stage</dt><dd>{stage}</dd></div>}
          {collab.commitment && time && <div className="thc-fact"><dt>Time</dt><dd>{time}</dd></div>}
        </dl>
      )}
      {hasPro && (
        <div className="thc-collab-sec">
          <div className="thc-sec-label">Who it's for</div>
          <dl className="thc-facts">
            {industries.length > 0 && (
              <div className="thc-fact">
                <dt>Industries</dt>
                <dd>{industries.slice(0, 3).map(label).join(' · ')}{industries.length > 3 && ` +${industries.length - 3}`}</dd>
              </div>
            )}
            {stages.length > 0 && <div className="thc-fact"><dt>Stages</dt><dd>{stages.map(label).join(' · ')}</dd></div>}
            {scope && <div className="thc-fact"><dt>Reach</dt><dd>{scope}</dd></div>}
          </dl>
        </div>
      )}
    </div>
  );
}
