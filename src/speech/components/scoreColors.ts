import type { AppTheme } from '@/theme/colors';

import type { ScoreBand, WordStatus } from '../speakingRules';

/** UI_SPEC 1.5: colour is never the only signal; labels and underlines go with it. */
export const scoreColor = (colors: AppTheme, band: ScoreBand | WordStatus) => {
  switch (band) {
    case 'excellent':
      return colors.scoreExcellent;
    case 'good':
      return colors.scoreGood;
    case 'fair':
      return colors.scoreFair;
    case 'poor':
      return colors.scorePoor;
    default:
      return colors.scoreNone;
  }
};
