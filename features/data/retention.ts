import { aiRetentionNotice } from '@/features/consent';

export { aiRetentionNotice };

export const deleteAllDisclosure = `This removes all Motive data on this device. Apple Health data and already-shared exports are not erased. ${aiRetentionNotice}`;
