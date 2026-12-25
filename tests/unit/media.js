import {mediaData, transportMethod} from '../../src/media/MediaData.js';
import {artworkPath, boundedPng} from '../../src/media/Artwork.js';
function assert(value, message) { if (!value) throw new Error(message); }
const properties = {Metadata: {'xesam:title': 'Track\nname', 'xesam:artist': ['Artist', null], 'mpris:artUrl': 'https://example.invalid/cover.png'},
    PlaybackStatus: 'Playing', CanControl: true, CanPause: true, CanPlay: true, CanGoNext: false, CanGoPrevious: true};
const data = mediaData(key => properties[key], 'Test player');
assert(data.title === 'Track name' && data.artist === 'Artist', 'literal bounded metadata');
assert(transportMethod(data, 'toggle') === 'Pause', 'playing uses Pause');
assert(transportMethod({...data, status: 'Paused'}, 'toggle') === 'Play', 'paused uses Play');
assert(transportMethod(data, 'next') === null, 'capability prevents unsupported command');
assert(transportMethod({...data, busy: true}, 'toggle') === null, 'command flood prevented');
assert(transportMethod(data, 'OpenUri') === null, 'transport allowlist');
properties.CanControl = false;
assert(!mediaData(key => properties[key], null).canPause, 'CanControl gates operations');
for (const uri of ['https://example.invalid/a.png', 'file:///etc/passwd', 'file:///cache/../secret', 'file://remote/cache/a.png'])
    assert(artworkPath(uri, '/cache') === null, 'reject remote/outside-cache URI');
assert(artworkPath('file:///cache/player/cover.png', '/cache').path === '/cache/player/cover.png', 'cache path accepted');
assert(!boundedPng(new Uint8Array(40)), 'invalid image header rejected');
const header = new Uint8Array(33);
header.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
header[19] = 1; header[23] = 1;
assert(boundedPng(header), 'bounded PNG dimensions accepted');
header[16] = 1;
assert(!boundedPng(header), 'huge decoded dimensions rejected');
print('PASS: media metadata, transport capabilities/allowlist, artwork URI and size boundaries');
