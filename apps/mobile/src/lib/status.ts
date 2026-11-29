import { colors } from '@/constants/theme';
import type { VerseStatus } from './api';

export const STATUS_UI: Record<VerseStatus, { text: string; color: string; bg: string }> = {
  locked: { text: '🔒 잠김', color: colors.muted, bg: colors.bg },
  new: { text: '암송 전', color: colors.primary, bg: colors.primarySoft },
  due: { text: '복습 필요', color: colors.danger, bg: colors.dangerSoft },
  memorized: { text: '✓ 암송 완료', color: colors.success, bg: colors.successSoft },
};
