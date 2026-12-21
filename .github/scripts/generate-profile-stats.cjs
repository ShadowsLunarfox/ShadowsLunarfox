const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { parseOverview, parseLanguages, validateStreak, renderDashboard } = require('./profile-stat-cards.cjs');

const statsOrigin = 'https://github-stats-extended.vercel.app';
const maxAttempts = 3;

async function fetchStatsResponse(url, request) {
  for (let attempt = 1; ; attempt++) {
    if (attempt > 1) await delay((attempt - 1) * 1000);
    let response;
    try {
      response = await request(url, { signal: AbortSignal.timeout(30000) });
      if (response.ok) return await response.text();
    } catch (error) {
      if (attempt === maxAttempts) {
        throw new Error(`Could not read ${url.hostname}${url.pathname}: ${error.cause?.code || error.message}`, { cause: error });
      }
      continue;
    }
    if (response.status < 500 || attempt === maxAttempts) {
      throw new Error(`Profile statistics are unavailable (${url.hostname}${url.pathname}, HTTP ${response.status})`);
    }
    await response.body?.cancel().catch(() => {});
  }
}

async function fetchProfileStats(username, request = fetch) {
  const overviewUrl = new URL('/api', statsOrigin);
  overviewUrl.search = new URLSearchParams({ username, include_all_commits: 'false', count_private: 'false', number_format: 'long', disable_animations: 'true' }).toString();
  const streakUrl = new URL('https://streak-stats.demolab.com/');
  streakUrl.search = new URLSearchParams({ user: username, type: 'json', mode: 'daily', timezone: 'Asia/Kuala_Lumpur' }).toString();
  const languagesUrl = new URL('/api/top-langs/', statsOrigin);
  languagesUrl.search = new URLSearchParams({ username, layout: 'compact', langs_count: '20', disable_animations: 'true' }).toString();
  const responses = await Promise.all([overviewUrl, streakUrl, languagesUrl].map(url => fetchStatsResponse(url, request)));
  return { overview: parseOverview(responses[0]), streak: validateStreak(JSON.parse(responses[1])), languages: parseLanguages(responses[2]) };
}

async function main() {
  const root = path.resolve(__dirname, '../..');
  const data = process.argv.includes('--from-snapshot')
    ? JSON.parse(await fs.readFile(path.join(root, 'assets/profile/statistics.json'), 'utf8'))
    : await fetchProfileStats(process.env.PROFILE_USERNAME || 'ShadowsLunarfox');
  // Finish fetching, validating and rendering both themes before updating snapshots.
  const cards = ['dark', 'light'].flatMap(theme => [false, true].map(compact => ({
    file: path.join(root, `assets/profile/stats-dashboard-${theme}${compact ? '-compact' : ''}.svg`), svg: renderDashboard(data, theme, compact),
  })));
  for (const card of cards) await fs.writeFile(card.file, card.svg);
  await fs.writeFile(path.join(root, 'assets/profile/statistics.json'), JSON.stringify(data, null, 2) + '\n');
  console.log('Generated the animated GitHub statistics dashboard in light and dark themes.');
}

module.exports = { fetchProfileStats };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
