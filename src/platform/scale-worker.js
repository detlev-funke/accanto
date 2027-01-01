import { serve } from '../core/lane.js';
import { scale } from './scale.js';

serve(({ blob, want }) => scale(blob, want));
