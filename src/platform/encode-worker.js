import { serve } from '../core/lane.js';
import { redraw } from './image.js';

serve(({ file, want }) => redraw(file, want));
