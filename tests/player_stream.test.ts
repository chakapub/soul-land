import test from 'node:test';
import assert from 'node:assert/strict';
import { getServer1Url, getServer2Url } from '../src/components/VideoPlayer';
import type { Episode } from '../src/types';

test('getServer1Url prioritizes native HLS stream when serverKhmerUrl is a Rumble embed', () => {
  const ep: Episode = {
    episodeNumber: 2,
    title: 'ភាគ ២',
    videoUrl: 'https://rumble.com/embed/v7foq90/?pub=4qvq5y',
    serverKhmerUrl: 'https://rumble.com/embed/v7foq90/?pub=4qvq5y',
    hlsUrl: 'https://rumble.com/hls-vod/NPaStifJuXE/playlist.m3u8',
    duration: '17:37',
    createdAt: new Date().toISOString()
  };

  const url = getServer1Url(ep);
  assert.equal(url, 'https://rumble.com/hls-vod/NPaStifJuXE/playlist.m3u8');
});

test('getServer1Url falls back to serverKhmerUrl if hlsUrl is empty', () => {
  const ep: Episode = {
    episodeNumber: 1,
    title: 'ភាគ ១',
    serverKhmerUrl: 'https://rumble.com/embed/v7foq7y/?pub=4qvq5y',
    hlsUrl: '',
    createdAt: new Date().toISOString()
  };

  const url = getServer1Url(ep);
  assert.equal(url, 'https://rumble.com/embed/v7foq7y/?pub=4qvq5y');
});

test('getServer2Url prioritizes hlsUrlEn when serverEnglishUrl is an embed link', () => {
  const ep: Episode = {
    episodeNumber: 1,
    title: 'Episode 1',
    serverEnglishUrl: 'https://rumble.com/embed/v7foq7y/?pub=4qvq5y',
    hlsUrlEn: 'https://rumble.com/hls-vod/dNJrg-b-v2k/playlist.m3u8',
    createdAt: new Date().toISOString()
  };

  const url = getServer2Url(ep);
  assert.equal(url, 'https://rumble.com/hls-vod/dNJrg-b-v2k/playlist.m3u8');
});
