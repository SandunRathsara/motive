import { z } from 'zod';

/** SAFE-2 Warning Signs that text can carry; also the coach model's escalation enum (AI-1 amendment). */
export const textWarningSignIds = ['chestPain', 'fainting', 'severeBreathlessness', 'selfHarm', 'disorderedEating', 'medicalQuestion'] as const;
/** Warning Signs raised only by data (SAFE-5). Never accepted from the model. */
export const dataWarningSignIds = ['suddenWeightChange', 'sustainedUnderFloor'] as const;
export const warningSignIds = [...textWarningSignIds, ...dataWarningSignIds] as const;

export const textWarningSignSchema = z.enum(textWarningSignIds);
export const dataWarningSignSchema = z.enum(dataWarningSignIds);
export const warningSignSchema = z.enum(warningSignIds);
export type TextWarningSignId = z.infer<typeof textWarningSignSchema>;
export type DataWarningSignId = z.infer<typeof dataWarningSignSchema>;
export type WarningSignId = z.infer<typeof warningSignSchema>;
