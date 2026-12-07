import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KHMER_CONSONANTS,
  LATIN_ALPHABET,
  isLatinAlphabetDomain,
  extractCleanTitleForSortAndFilter,
  matchesAlphabetFilter,
  sortSeriesOptimally
} from './catalog';

test('KHMER_CONSONANTS has all 33 consonants from ក to អ and LATIN_ALPHABET has 26 letters A to Z', () => {
  assert.equal(KHMER_CONSONANTS.length, 33);
  assert.equal(KHMER_CONSONANTS[0], 'ក');
  assert.equal(KHMER_CONSONANTS[32], 'អ');
  assert.equal(LATIN_ALPHABET.length, 26);
  assert.equal(LATIN_ALPHABET[0], 'A');
  assert.equal(LATIN_ALPHABET[25], 'Z');
});

test('isLatinAlphabetDomain returns true for donghua, anime, movie, recap and false for series, ai', () => {
  assert.equal(isLatinAlphabetDomain('donghua'), true);
  assert.equal(isLatinAlphabetDomain('anime'), true);
  assert.equal(isLatinAlphabetDomain('movie'), true);
  assert.equal(isLatinAlphabetDomain('recap'), true);
  assert.equal(isLatinAlphabetDomain('series'), false);
  assert.equal(isLatinAlphabetDomain('ai'), false);
});

test('extractCleanTitleForSortAndFilter strips generic prefixes like រឿង and សម្រាយរឿង', () => {
  assert.equal(extractCleanTitleForSortAndFilter('រឿង ប្រយុទ្ធទៅកាន់មេឃា'), 'ប្រយុទ្ធទៅកាន់មេឃា');
  assert.equal(extractCleanTitleForSortAndFilter('[4K] ភាពយន្ត កំពូលអ្នកប្រយុទ្ធ'), 'កំពូលអ្នកប្រយុទ្ធ');
  assert.equal(extractCleanTitleForSortAndFilter('សម្រាយរឿង អាថ៌កំបាំងភ្នំទឹកកក'), 'អាថ៌កំបាំងភ្នំទឹកកក');
});

test('matchesAlphabetFilter matches Khmer consonants ក-អ accurately after stripping prefixes', () => {
  const s1 = { title: 'រឿង ប្រយុទ្ធទៅកាន់មេឃា' };
  assert.equal(matchesAlphabetFilter(s1, 'ប'), true); // clean title starts with ប
  assert.equal(matchesAlphabetFilter(s1, 'រ'), false); // prefix រឿង was stripped!

  const sMultiWord = { title: 'រឿង ប្រយុទ្ធទៅកាន់ មេឃា' };
  assert.equal(matchesAlphabetFilter(sMultiWord, 'ប'), true);
  assert.equal(matchesAlphabetFilter(sMultiWord, 'ម'), true); // second word starts with ម

  const s2 = { title: 'កំណើតពិភពថ្មី' };
  assert.equal(matchesAlphabetFilter(s2, 'ក'), true);
  assert.equal(matchesAlphabetFilter(s2, 'ឡ'), false);
});

test('matchesAlphabetFilter matches Latin A-Z for English titles and phonetic Khmer fallback for Donghua/Anime/Movie', () => {
  const sEn = { title: 'Soul Land 2: Peerless Tang Sect' };
  assert.equal(matchesAlphabetFilter(sEn, 'S'), true);
  assert.equal(matchesAlphabetFilter(sEn, 'P'), true);
  assert.equal(matchesAlphabetFilter(sEn, 'Z'), false);

  const sKhmerDonghua = { title: 'ប្រយុទ្ធទៅកាន់មេឃា' }; // starts with ប -> B/P
  assert.equal(matchesAlphabetFilter(sKhmerDonghua, 'B'), true);
  assert.equal(matchesAlphabetFilter(sKhmerDonghua, 'P'), true);
  assert.equal(matchesAlphabetFilter(sKhmerDonghua, 'Z'), false);
});

test('sortSeriesOptimally prioritizes series with episodes and orders seasons sequentially', () => {
  const items = [
    { id: '1', title: 'រឿង កំពូលយុទ្ធសិល្ប៍ រដូវកាលទី 2', seasonNumber: 2, episodes: [{ id: 'e1' }] as any, views: 500 },
    { id: '2', title: 'រឿង កំពូលយុទ្ធសិល្ប៍ រដូវកាលទី 1', seasonNumber: 1, episodes: [{ id: 'e2' }] as any, views: 100 },
    { id: '3', title: 'រឿង មិនទាន់មានភាគ', seasonNumber: 0, episodes: [] as any, views: 9999 }
  ];

  const sortedBest = sortSeriesOptimally(items, 'best');
  // Item 3 has 0 episodes so it goes last; Season 1 comes before Season 2
  assert.equal(sortedBest[0].id, '2');
  assert.equal(sortedBest[1].id, '1');
  assert.equal(sortedBest[2].id, '3');
});

test('getProductionShareUrl generates canonical chakrapub.com deep-links', async () => {
  const { getProductionShareUrl, PRODUCTION_CANONICAL_ORIGIN } = await import('../utils');
  assert.equal(PRODUCTION_CANONICAL_ORIGIN, 'https://www.chakrapub.com');

  // Exact format requested by user: https://www.chakrapub.com/?tab=ai&series=series-1793024849128&ep=1
  const aiUrl = getProductionShareUrl({ domain: 'ai', seriesId: 'series-1793024849128', episodeNumber: 1 });
  assert.equal(aiUrl, 'https://www.chakrapub.com/?tab=ai&series=series-1793024849128&ep=1');

  // Series format: https://www.chakrapub.com/?tab=series&series=series-1790583222508&ep=161
  const seriesUrl = getProductionShareUrl({ domain: 'series', seriesId: 'series-1790583222508', episodeNumber: '161' });
  assert.equal(seriesUrl, 'https://www.chakrapub.com/?tab=series&series=series-1790583222508&ep=161');

  // Series without ep:
  const withoutEp = getProductionShareUrl({ domain: 'donghua', seriesId: 'series-123' });
  assert.equal(withoutEp, 'https://www.chakrapub.com/?tab=donghua&series=series-123');

  // Empty / root:
  assert.equal(getProductionShareUrl(), 'https://www.chakrapub.com/');
});

test('extractSeasonNumber, getCleanBaseTitle, and findSiblingSeasons detect and sort drama seasons sequentially', async () => {
  const { extractSeasonNumber, getCleanBaseTitle, findSiblingSeasons } = await import('../utils');

  // Test extractSeasonNumber
  assert.equal(extractSeasonNumber({ title: 'Soul Land 1' }), 1);
  assert.equal(extractSeasonNumber({ title: 'Soul Land 5' }), 5);
  assert.equal(extractSeasonNumber({ title: 'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 1' }), 1);
  assert.equal(extractSeasonNumber({ title: 'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 2' }), 2);
  assert.equal(extractSeasonNumber({ title: 'រឿង កំពូលយុទ្ធសិល្ប៍ វគ្គ ៣' }), 3);
  assert.equal(extractSeasonNumber({ title: 'រឿងទូទៅ', seasonNumber: 4 }), 4);

  // Test getCleanBaseTitle
  assert.equal(getCleanBaseTitle('Soul Land 1'), 'Soul Land');
  assert.equal(getCleanBaseTitle('Soul Land 5'), 'Soul Land');
  assert.equal(getCleanBaseTitle('ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 1'), 'ប្រយុទ្ធទៅកាន់មេឃា');
  assert.equal(getCleanBaseTitle('ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 2'), 'ប្រយុទ្ធទៅកាន់មេឃា');

  // Test findSiblingSeasons
  const list = [
    { id: 'btth-2', title: 'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 2', seasonNumber: 2 },
    { id: 'other', title: 'រឿងផ្សេងទៀត ភាគ ១' },
    { id: 'btth-1', title: 'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 1', seasonNumber: 1 },
    { id: 'btth-3', title: 'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 3', seasonNumber: 3 }
  ];

  const siblings = findSiblingSeasons({ id: 'btth-1', title: 'ប្រយុទ្ធទៅកាន់មេឃា រដូវកាលទី 1' }, list);
  assert.equal(siblings.length, 3);
  assert.equal(siblings[0].id, 'btth-1'); // Season 1
  assert.equal(siblings[1].id, 'btth-2'); // Season 2
  assert.equal(siblings[2].id, 'btth-3'); // Season 3
});

test('KHMER_DUBBED_CATEGORIES has separate Donghua 3D & 2D buttons, Anime, Movie, and រឿងភាគ, and KHMER_SUB_GENRES has 9 pure sub-genres', async () => {
  const { KHMER_DUBBED_CATEGORIES, KHMER_SUB_GENRES, DOMAIN_CATEGORIES, getSeriesForDomainAndCategory } = await import('./catalog');

  // Verify KHMER_DUBBED_CATEGORIES with distinct Donghua 3D and Donghua 2D buttons
  assert.deepEqual(KHMER_DUBBED_CATEGORIES, ['ទាំងអស់', 'Donghua 3D', 'Donghua 2D', 'Anime', 'Movie', 'រឿងភាគ']);
  assert.deepEqual(DOMAIN_CATEGORIES.series, KHMER_DUBBED_CATEGORIES);

  // Verify KHMER_SUB_GENRES has all pure sub-genres + ទាំងអស់ matching Admin and Frontend
  assert.deepEqual(KHMER_SUB_GENRES, [
    'ទាំងអស់',
    'វាយប្រហារ',
    'ផ្សងព្រេង',
    'រន្ធត់',
    'ស្នេហា',
    'កំប្លែង',
    'កើតជាថ្មី',
    'បណ្ដុះធាតុ',
    'យុទ្ធសិល្ប៍',
    'បុរាណ',
    'វិទ្យាសាស្ត្រ',
    'អាថ៌កំបាំង',
    'ចិន្តន័យ',
    'មនោសញ្ចេតនា',
    'ជីវិតប្រចាំថ្ងៃ',
    'ប្រវត្តិសាស្ត្រ',
    'និទានរឿងរន្ធត់',
    'រដូវកាល',
    'ត្រៀមចេញ'
  ]);

  const sampleSeries = [
    { id: 's1', title: 'ដុងហួរ 3D បណ្ដុះធាតុ', category: 'Donghua 3D', description: 'បណ្ដុះធាតុ ថាមពល', domain: 'series' },
    { id: 's2', title: 'ដុងហួរ 2D កំប្លែង', category: 'Donghua 2D', description: 'កំប្លែង ស្នេហា', domain: 'series' },
    { id: 's3', title: 'អានីមេ វាយប្រហារ', category: 'Anime', description: 'វាយប្រហារ កើតជាថ្មី', domain: 'series' },
    { id: 's4', title: 'ភាពយន្ត បុរាណ', category: 'Movie', description: 'រឿងបុរាណ ប្រវត្តិសាស្ត្រ', domain: 'series' },
    { id: 's5', title: 'រឿងភាគ យុទ្ធសិល្ប៍', category: 'រឿងភាគ', description: 'យុទ្ធសិល្ប៍ xianxia', domain: 'series' }
  ];

  // Test direct primary buttons
  const donghua3D = getSeriesForDomainAndCategory(sampleSeries, 'series', 'Donghua 3D');
  assert.equal(donghua3D.length, 1);
  assert.equal(donghua3D[0].id, 's1');

  const donghua2D = getSeriesForDomainAndCategory(sampleSeries, 'series', 'Donghua 2D');
  assert.equal(donghua2D.length, 1);
  assert.equal(donghua2D[0].id, 's2');

  const anime = getSeriesForDomainAndCategory(sampleSeries, 'series', 'Anime');
  assert.equal(anime.length, 1);
  assert.equal(anime[0].id, 's3');

  const movie = getSeriesForDomainAndCategory(sampleSeries, 'series', 'Movie');
  assert.equal(movie.length, 1);
  assert.equal(movie[0].id, 's4');

  const drama = getSeriesForDomainAndCategory(sampleSeries, 'series', 'រឿងភាគ');
  assert.equal(drama.length, 1);
  assert.equal(drama[0].id, 's5');

  // Test secondary sub-genre filtering under primary category
  // Donghua 3D + បណ្ដុះធាតុ -> returns s1
  const d3dCultivation = getSeriesForDomainAndCategory(sampleSeries, 'series', 'Donghua 3D', 'បណ្ដុះធាតុ');
  assert.equal(d3dCultivation.length, 1);
  assert.equal(d3dCultivation[0].id, 's1');

  // Donghua 3D + កំប្លែង -> returns empty (s2 is 2D, not 3D)
  const d3dComedy = getSeriesForDomainAndCategory(sampleSeries, 'series', 'Donghua 3D', 'កំប្លែង');
  assert.equal(d3dComedy.length, 0);

  // All categories ('ទាំងអស់') + យុទ្ធសិល្ប៍ -> returns s5
  const allMartial = getSeriesForDomainAndCategory(sampleSeries, 'series', 'ទាំងអស់', 'យុទ្ធសិល្ប៍');
  assert.equal(allMartial.length, 1);
  assert.equal(allMartial[0].id, 's5');

  // All categories ('ទាំងអស់') + ទាំងអស់ -> returns all 5
  const allAll = getSeriesForDomainAndCategory(sampleSeries, 'series', 'ទាំងអស់', 'ទាំងអស់');
  assert.equal(allAll.length, 5);
});

test('getSeriesForDomainAndCategory accurately filters each of the 9 pure subgenres', async () => {
  const { getSeriesForDomainAndCategory } = await import('./catalog');

  const catalog = [
    { id: 'g1', title: 'រឿង ទីមួយ', domain: 'series', category: 'វាយប្រហារ', description: 'action fight' },
    { id: 'g2', title: 'រឿង ទីពីរ', domain: 'series', category: 'បុរាណ', description: 'historical palace' },
    { id: 'g3', title: 'រឿង ទីបី', domain: 'series', category: 'បណ្ដុះធាតុ', description: 'cultivation ថាមពល' },
    { id: 'g4', title: 'រឿង ទីបួន', domain: 'series', category: 'ផ្សងព្រេង', description: 'adventure fantasy' },
    { id: 'g5', title: 'រឿង ទីប្រាំ', domain: 'series', category: 'ស្នេហា', description: 'romance love' },
    { id: 'g6', title: 'រឿង ទីប្រាំមួយ', domain: 'series', category: 'កំប្លែង', description: 'comedy laugh' },
    { id: 'g7', title: 'រឿង ទីប្រាំពីរ', domain: 'series', category: 'កើតជាថ្មី', description: 'isekai reborn' },
    { id: 'g8', title: 'រឿង ទីប្រាំបី', domain: 'series', category: 'យុទ្ធសិល្ប៍', description: 'martial arts wuxia' },
    { id: 'g9', title: 'រឿង ទីប្រាំបួន', domain: 'series', category: 'វិទ្យាសាស្ត្រ', description: 'sci-fi robot mecha' }
  ];

  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'វាយប្រហារ')[0]?.id, 'g1');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'បុរាណ')[0]?.id, 'g2');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'បណ្ដុះធាតុ')[0]?.id, 'g3');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'ផ្សងព្រេង')[0]?.id, 'g4');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'ស្នេហា')[0]?.id, 'g5');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'កំប្លែង')[0]?.id, 'g6');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'កើតជាថ្មី')[0]?.id, 'g7');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'យុទ្ធសិល្ប៍')[0]?.id, 'g8');
  assert.equal(getSeriesForDomainAndCategory(catalog, 'series', 'ទាំងអស់', 'វិទ្យាសាស្ត្រ')[0]?.id, 'g9');
});

test('filterOutFakeSeedSeries and isFakeSeedSeries strip all unposted sample series while preserving real posted series', async () => {
  const { isFakeSeedSeries, filterOutFakeSeedSeries, getSeriesForDomainAndCategory } = await import('./catalog');

  const mixedList = [
    { id: 'series-1784572483714', title: 'ទឹកដីថាមពលវិញ្ញាណវគ្គ ៥', domain: 'series', category: 'វាយប្រហារ' },
    { id: 'series-1793024849128', title: 'អធិរាជចម្បាំង', domain: 'ai', category: 'វាយប្រហារ' },
    { id: 'series-drama-201', title: 'វាសនាអ្នកស្នងតំណែង', domain: 'series', category: 'រឿងភាគនិយាយខ្មែរ' },
    { id: 'series-drama-202', title: 'បេះដូងកុលាបក្រហម', domain: 'series', category: 'រឿងភាគនិយាយខ្មែរ' },
    { id: 'series-drama-203', title: 'អំណាចស្នេហ៍រាជវង្ស', domain: 'series', category: 'រឿងភាគនិយាយខ្មែរ' },
    { id: 'series-ai-501', title: 'ចក្រវាឡ AI សតវត្សរ៍ទី ៣០', domain: 'ai', category: 'រឿងAI' },
    { id: 'series-ai-502', title: 'មនុស្សយន្តមានវិញ្ញាណ (AI Awakening)', domain: 'ai', category: 'អនាគតកាល' },
    { id: 'series-ai-503', title: 'វិបត្តិមេរោគ AI អាថ៌កំបាំង', domain: 'ai', category: 'រន្ធត់' },
    { id: 'series-movie-101', title: 'ចក្រភពអាទិទេពអវកាស', domain: 'movie', category: 'ភាពយន្តហូលីវូដ' }
  ];

  assert.equal(isFakeSeedSeries(mixedList[0]), false);
  assert.equal(isFakeSeedSeries(mixedList[1]), false);
  assert.equal(isFakeSeedSeries(mixedList[2]), true);
  assert.equal(isFakeSeedSeries(mixedList[5]), true);

  const cleaned = filterOutFakeSeedSeries(mixedList);
  assert.equal(cleaned.length, 2);
  assert.deepEqual(cleaned.map(s => s.id), ['series-1784572483714', 'series-1793024849128']);

  // Also verify getSeriesForDomainAndCategory never returns fake series
  const aiFiltered = getSeriesForDomainAndCategory(mixedList, 'ai', 'ទាំងអស់');
  assert.equal(aiFiltered.length, 1);
  assert.equal(aiFiltered[0].id, 'series-1793024849128');
});

test('getSeriesTotalViews, getEpisodeViews, formatViewCount, and applySeriesViewIncrement compute and increment real views accurately', async () => {
  const { getSeriesTotalViews, getEpisodeViews, formatViewCount, applySeriesViewIncrement } = await import('../utils');

  const multiEpSeries = {
    id: 'series-1787790641030',
    title: 'គុជអមតៈធានី',
    views: 222,
    totalViews: 423,
    episodes: [
      { episodeNumber: 1, title: 'ភាគ ១', views: 181 },
      { episodeNumber: 2, title: 'ភាគ ២', views: 18 }
    ]
  };

  assert.equal(getSeriesTotalViews(multiEpSeries), 423);
  assert.equal(getEpisodeViews(multiEpSeries.episodes[0], multiEpSeries), 181);
  assert.equal(getEpisodeViews(multiEpSeries.episodes[1], multiEpSeries), 18);
  assert.equal(formatViewCount(423), '423');
  assert.equal(formatViewCount(12450), '12,450');

  // Increment Episode 1 view by +1
  const afterViewEp1 = applySeriesViewIncrement(multiEpSeries, 1);
  assert.equal(getSeriesTotalViews(afterViewEp1), 424);
  assert.equal(getEpisodeViews(afterViewEp1.episodes[0], afterViewEp1), 182);
  assert.equal(getEpisodeViews(afterViewEp1.episodes[1], afterViewEp1), 18);

  // Single-episode movie fallback when ep.views is 0
  const singleMovie = {
    id: 'movie-1',
    title: 'ភាពយន្តទោល',
    views: 95,
    totalViews: 95,
    episodes: [{ episodeNumber: 1, title: 'Full Movie', views: 0 }]
  };
  assert.equal(getEpisodeViews(singleMovie.episodes[0], singleMovie), 95);
});

test('extractSeasonNumber does not mistake episode objects or episode titles (ភាគ១-១០, ភាគ ២) for season numbers, and resolveNewEpisodeSubmission prevents Episode 1 overwrite', async () => {
  const {
    extractSeasonNumber,
    getNextEpisodeNumberForSeries,
    resolveNewEpisodeSubmission
  } = await import('../utils');

  // 1. Episode objects with seasonNumber: 0 and titles like "ភាគ១-១០" or "ភាគ ២" must return 0 (no season), NOT Season 10 or Season 2!
  assert.equal(extractSeasonNumber({ episodeNumber: 1, seasonNumber: 0, title: 'ភាគ១-១០', videoUrl: 'https://youtu.be/1' }), 0);
  assert.equal(extractSeasonNumber({ episodeNumber: 2, seasonNumber: 0, title: 'ភាគ ២', videoUrl: 'https://youtu.be/2' }), 0);
  assert.equal(extractSeasonNumber({ episodeNumber: 5, seasonNumber: 0, title: 'ភាគ ៥', videoUrl: 'https://youtu.be/5' }), 0);

  // 2. getNextEpisodeNumberForSeries accounts for both episodeNumber and episodeRange (e.g., ១-១០ -> next is 11)
  const fiveEpSeries = [
    { episodeNumber: 1, title: 'ភាគ១-១០', episodeRange: '១-១០', videoUrl: 'u1' },
    { episodeNumber: 2, title: 'ភាគ១១-២០', episodeRange: '១១-២០', videoUrl: 'u2' },
    { episodeNumber: 3, title: 'ភាគ២១-៣០', episodeRange: '២១-៣០', videoUrl: 'u3' },
    { episodeNumber: 4, title: 'ភាគ៣១-៥០', episodeRange: '៣១-៥០', videoUrl: 'u4' },
    { episodeNumber: 51, title: 'ភាគ ៥១', videoUrl: 'u5' }
  ];
  assert.equal(getNextEpisodeNumberForSeries(fiveEpSeries), 52);

  // 3. resolveNewEpisodeSubmission prevents overwriting Episode 1 when Admin uploads 5 videos sequentially while leaving newEpNumber at '1'
  const currentEpisodes: any[] = [];
  for (let i = 1; i <= 5; i++) {
    const resolved = resolveNewEpisodeSubmission(currentEpisodes, '1', '', `https://youtu.be/video-${i}`);
    assert.equal(resolved.episodeNumber, i);
    assert.equal(resolved.nextSuggestedEpisodeNumber, i + 1);
    currentEpisodes.push({
      episodeNumber: resolved.episodeNumber,
      title: resolved.title,
      videoUrl: `https://youtu.be/video-${i}`
    });
  }
  assert.equal(currentEpisodes.length, 5);
  assert.deepEqual(currentEpisodes.map(e => e.episodeNumber), [1, 2, 3, 4, 5]);
});

