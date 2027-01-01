import { seal } from './blossom.js';
import { serve } from './lane.js';

serve(async ({ file }) => { const x = await seal(file); return { ...x, data: new Blob([x.data]) }; }); // a Blob crosses over and goes to the network without being copied
