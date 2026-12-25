import {MediaWidget} from '../../src/media/MediaWidget.js';
import {IslandWidget} from '../../src/island/IslandWidget.js';
if (!MediaWidget || !IslandWidget) throw Error('Missing UI exports');
print('PASS: media and island UI module imports (actor rendering not tested)');
