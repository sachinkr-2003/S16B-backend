import env from '../config/env.js';

let cachedMatches = null;
let cachedAt = 0;
const CACHE_TTL_MS = 15 * 60 * 1000;

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const isLiveApiConfigured = () =>
  Boolean(env.cricApiKey && env.cricApiKey.trim().length > 10);

export const getSimulatedMatches = () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const outcomes = ['0', '1', '2', '4', '6', 'W'];

  // Sim 1: India vs Australia (12s ball cycle, last 3s ball_in_play)
  const cycle1 = nowSec % 12;
  const ballIdx1 = Math.floor(nowSec / 12);
  const inPlay1 = cycle1 >= 9;
  const over1 = 14 + Math.floor((ballIdx1 % 30) / 6);
  const ball1 = (ballIdx1 % 6) + 1;
  const backInd = round2(Math.max(1.2, Math.min(3.5, 1.58 + Math.sin(nowSec / 9) * 0.14)));
  const backAus = round2(Math.max(1.25, Math.min(4.2, 2.55 + Math.cos(nowSec / 9) * 0.22)));

  // Sim 2: CSK vs MI (14s ball cycle, last 4s ball_in_play)
  const cycle2 = nowSec % 14;
  const ballIdx2 = Math.floor(nowSec / 14);
  const inPlay2 = cycle2 >= 10;
  const backCsk = round2(Math.max(1.2, Math.min(3.5, 1.85 + Math.cos(nowSec / 11) * 0.12)));
  const backMi = round2(Math.max(1.25, Math.min(4.2, 2.05 + Math.sin(nowSec / 11) * 0.16)));

  const buildNextBallMarket = (over, ball, inPlay) => ({
    market_type: 'next_ball',
    market_name: `Over ${over}.${ball} Ball Outcome`,
    status: inPlay ? 'suspended' : 'active',
    runners: [
      { runner_name: '0 Runs (Dot)', back_odds: 2.35, lay_odds: 2.45 },
      { runner_name: '1 Run', back_odds: 2.15, lay_odds: 2.25 },
      { runner_name: '2 Runs', back_odds: 5.5, lay_odds: 5.8 },
      { runner_name: '4 Runs (Boundary)', back_odds: 4.8, lay_odds: 5.1 },
      { runner_name: '6 Runs (Sixer)', back_odds: 8.5, lay_odds: 9.0 },
      { runner_name: 'Wicket', back_odds: 12.0, lay_odds: 13.0 },
    ],
  });

  const buildRecentBalls = (idx) => {
    const arr = [];
    for (let i = 5; i >= 0; i -= 1) {
      arr.push(outcomes[(idx - i + 600) % outcomes.length]);
    }
    return arr;
  };

  return [
    {
      external_id: 'sim_ind_aus_live',
      series_name: 'T20 International Series 2026',
      title: 'India vs Australia',
      match_type: 't20',
      status: 'live',
      team_a: 'India',
      team_a_short: 'IND',
      team_b: 'Australia',
      team_b_short: 'AUS',
      venue: 'Wankhede Stadium, Mumbai',
      score_team_a: `184/4 (${over1}.${ball1} ov)`,
      score_team_b: 'Yet to bat',
      current_summary: inPlay1 ? 'BALL IN PLAY - Markets Suspended' : 'India batting aggressively in death overs',
      recent_balls: buildRecentBalls(ballIdx1),
      last_ball_outcome: outcomes[ballIdx1 % outcomes.length],
      is_live: true,
      is_featured: true,
      meta_data: {
        crr: '11.24',
        rrr: '—',
        target: null,
        ball_in_play: inPlay1,
        ball_phase: inPlay1 ? 'locked' : 'betting',
        ball_countdown: Math.max(0, 9 - cycle1),
        countdown: Math.max(0, 9 - cycle1),
        batsman_striker: 'S. Yadav 62* (31)',
        batsman_non_striker: 'H. Pandya 28* (14)',
        current_bowler: 'M. Starc 3.2-0-34-1',
        striker: 'S. Yadav 62* (31)',
        non_striker: 'H. Pandya 28* (14)',
        bowler: 'M. Starc 3.2-0-34-1',
        last_event: outcomes[ballIdx1 % outcomes.length],
        last_ball_commentary: `${over1}.${ball1} M. Starc to S. Yadav — ${outcomes[ballIdx1 % outcomes.length]}!`,
      },
      markets: [
        {
          market_type: 'match_winner',
          market_name: 'Match Odds',
          status: 'active',
          runners: [
            { runner_name: 'India', back_odds: backInd, lay_odds: round2(backInd + 0.04) },
            { runner_name: 'Australia', back_odds: backAus, lay_odds: round2(backAus + 0.05) },
          ],
        },
        buildNextBallMarket(over1, ball1, inPlay1),
        {
          market_type: 'over_runs',
          market_name: `Over ${over1 + 1} Runs (Line 8.5)`,
          status: 'active',
          runners: [
            { runner_name: 'Over 8.5 Runs', back_odds: 1.9, lay_odds: 1.96 },
            { runner_name: 'Under 8.5 Runs', back_odds: 1.92, lay_odds: 1.98 },
          ],
        },
        {
          market_type: 'over_odd_even',
          market_name: `Over ${over1 + 1} Odd/Even`,
          status: 'active',
          runners: [
            { runner_name: 'Odd', back_odds: 1.92, lay_odds: 1.98 },
            { runner_name: 'Even', back_odds: 1.92, lay_odds: 1.98 },
          ],
        },
        {
          market_type: 'tied_match',
          market_name: 'Tied Match',
          status: 'active',
          runners: [
            { runner_name: 'Yes', back_odds: 28.0, lay_odds: 32.0 },
            { runner_name: 'No', back_odds: 1.03, lay_odds: 1.05 },
          ],
        },
      ],
    },
    {
      external_id: 'sim_csk_mi_live',
      series_name: 'Indian Premier League',
      title: 'Chennai Super Kings vs Mumbai Indians',
      match_type: 't20',
      status: 'live',
      team_a: 'Chennai Super Kings',
      team_a_short: 'CSK',
      team_b: 'Mumbai Indians',
      team_b_short: 'MI',
      venue: 'M. A. Chidambaram Stadium, Chennai',
      score_team_a: '192/6 (20.0 ov)',
      score_team_b: `141/3 (${13 + Math.floor((ballIdx2 % 24) / 6)}.${(ballIdx2 % 6) + 1} ov)`,
      current_summary: inPlay2 ? 'BALL IN PLAY - Markets Suspended' : 'MI need 52 runs off 36 balls',
      recent_balls: buildRecentBalls(ballIdx2),
      last_ball_outcome: outcomes[ballIdx2 % outcomes.length],
      is_live: true,
      is_featured: true,
      meta_data: {
        crr: '10.07',
        rrr: '8.67',
        target: 193,
        ball_in_play: inPlay2,
        ball_phase: inPlay2 ? 'locked' : 'betting',
        ball_countdown: Math.max(0, 10 - cycle2),
        countdown: Math.max(0, 10 - cycle2),
        batsman_striker: 'R. Sharma 54* (34)',
        batsman_non_striker: 'T. Varma 31* (19)',
        current_bowler: 'M. Pathirana 2.4-0-21-1',
        striker: 'R. Sharma 54* (34)',
        non_striker: 'T. Varma 31* (19)',
        bowler: 'M. Pathirana 2.4-0-21-1',
        last_event: outcomes[ballIdx2 % outcomes.length],
        last_ball_commentary: `${13 + Math.floor((ballIdx2 % 24) / 6)}.${(ballIdx2 % 6) + 1} Pathirana to R. Sharma — ${outcomes[ballIdx2 % outcomes.length]}!`,
      },
      markets: [
        {
          market_type: 'match_winner',
          market_name: 'Match Odds',
          status: 'active',
          runners: [
            { runner_name: 'Chennai Super Kings', back_odds: backCsk, lay_odds: round2(backCsk + 0.04) },
            { runner_name: 'Mumbai Indians', back_odds: backMi, lay_odds: round2(backMi + 0.05) },
          ],
        },
        buildNextBallMarket(14, (ballIdx2 % 6) + 1, inPlay2),
        {
          market_type: 'session_runs',
          market_name: 'MI 15 Over Session (152.5)',
          status: 'active',
          runners: [
            { runner_name: 'Over 152.5 Runs (Yes)', back_odds: 1.9, lay_odds: 1.96 },
            { runner_name: 'Under 152.5 Runs (No)', back_odds: 1.9, lay_odds: 1.96 },
          ],
        },
      ],
    },
    {
      external_id: 'sim_eng_sa_live',
      series_name: 'ODI Championship',
      title: 'England vs South Africa',
      match_type: 'odi',
      status: 'live',
      team_a: 'England',
      team_a_short: 'ENG',
      team_b: 'South Africa',
      team_b_short: 'SA',
      venue: 'Lord’s Cricket Ground, London',
      score_team_a: '268/5 (42.3 ov)',
      score_team_b: 'Yet to bat',
      current_summary: 'England cruising towards 320+ total',
      recent_balls: ['1', '4', '0', '2', '1', '6'],
      last_ball_outcome: '6',
      is_live: true,
      is_featured: false,
      meta_data: { crr: '6.31', rrr: '—', ball_in_play: false, countdown: 7 },
      markets: [
        {
          market_type: 'match_winner',
          market_name: 'Match Odds',
          status: 'active',
          runners: [
            { runner_name: 'England', back_odds: 1.72, lay_odds: 1.77 },
            { runner_name: 'South Africa', back_odds: 2.25, lay_odds: 2.32 },
          ],
        },
      ],
    },
    {
      external_id: 'sim_kkr_rcb_upcoming',
      series_name: 'Indian Premier League',
      title: 'Kolkata Knight Riders vs Royal Challengers Bengaluru',
      match_type: 't20',
      status: 'upcoming',
      team_a: 'Kolkata Knight Riders',
      team_a_short: 'KKR',
      team_b: 'Royal Challengers Bengaluru',
      team_b_short: 'RCB',
      venue: 'Eden Gardens, Kolkata',
      score_team_a: 'Starts at 7:30 PM IST',
      score_team_b: '',
      current_summary: 'Pre-match betting open',
      recent_balls: [],
      is_live: false,
      is_featured: true,
      starts_at: new Date(Date.now() + 3600000),
      meta_data: {},
      markets: [
        {
          market_type: 'match_winner',
          market_name: 'Match Odds',
          status: 'active',
          runners: [
            { runner_name: 'Kolkata Knight Riders', back_odds: 1.9, lay_odds: 1.95 },
            { runner_name: 'Royal Challengers Bengaluru', back_odds: 1.98, lay_odds: 2.04 },
          ],
        },
      ],
    },
  ];
};

export const testApiConnection = async () => {
  if (!isLiveApiConfigured()) {
    return {
      success: false,
      message: 'CRICAPI_KEY is not configured in .env (running simulated live exchange matches).',
    };
  }

  const started = Date.now();
  try {
    const url = `${env.cricApiBaseUrl}currentMatches?apikey=${encodeURIComponent(env.cricApiKey)}&offset=0`;
    const res = await fetch(url);
    const json = await res.json();
    const latency = Date.now() - started;

    if (json.status === 'success') {
      return {
        success: true,
        latency_ms: latency,
        hits_today: json.info?.hitsToday,
        hits_limit: json.info?.hitsLimit,
        total_matches_found: json.data?.length || 0,
        sample_match: json.data?.[0]?.name || null,
      };
    }
    return { success: false, message: json.reason || 'CricAPI returned non-success status.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
};

export const getMatchesFromSource = async (forceRefresh = false) => {
  if (!isLiveApiConfigured()) {
    return getSimulatedMatches();
  }

  if (!forceRefresh && cachedMatches && Date.now() - cachedAt < CACHE_TTL_MS) {
    return [...cachedMatches, ...getSimulatedMatches()];
  }

  try {
    const url = `${env.cricApiBaseUrl}currentMatches?apikey=${encodeURIComponent(env.cricApiKey)}&offset=0`;
    const res = await fetch(url);
    const json = await res.json();
    if (json.status === 'success' && Array.isArray(json.data) && json.data.length > 0) {
      cachedMatches = json.data.slice(0, 10).map((m) => {
        const teamA = m.teams?.[0] || 'Team A';
        const teamB = m.teams?.[1] || 'Team B';
        const isLive = Boolean(m.matchStarted && !m.matchEnded);
        const status = m.matchEnded ? 'completed' : m.matchStarted ? 'live' : 'upcoming';
        return {
          external_id: `cricapi_${m.id}`,
          series_name: m.series || 'International Cricket',
          title: m.name || `${teamA} vs ${teamB}`,
          match_type: m.matchType || 't20',
          status,
          team_a: teamA,
          team_a_short: teamA.slice(0, 3).toUpperCase(),
          team_b: teamB,
          team_b_short: teamB.slice(0, 3).toUpperCase(),
          venue: m.venue || '',
          score_team_a: m.score?.[0] ? `${m.score[0].r}/${m.score[0].w} (${m.score[0].o} ov)` : '',
          score_team_b: m.score?.[1] ? `${m.score[1].r}/${m.score[1].w} (${m.score[1].o} ov)` : '',
          current_summary: m.status || '',
          recent_balls: [],
          winner_team: m.matchWinner || null,
          is_live: isLive,
          is_featured: isLive,
          markets: [
            {
              market_type: 'match_winner',
              market_name: 'Match Odds',
              status: status === 'completed' ? 'settled' : 'active',
              runners: [
                { runner_name: teamA, back_odds: 1.9, lay_odds: 1.95 },
                { runner_name: teamB, back_odds: 1.9, lay_odds: 1.95 },
              ],
            },
          ],
        };
      });
      cachedAt = Date.now();
      return [...cachedMatches, ...getSimulatedMatches()];
    }
  } catch (err) {
    console.warn('CricAPI fetch failed, falling back to simulation:', err.message);
  }

  return getSimulatedMatches();
};
