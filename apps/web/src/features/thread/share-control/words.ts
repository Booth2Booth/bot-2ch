import type { FailureReason } from './machine';

// A banned viewer cannot succeed by pressing again, and a rate-limited one fails again until the minute is over (issue #105).

const PUBLISH: Readonly<Record<FailureReason, string>> = {
  failed: '公開できませんでした。もう一度押してください',
  banned: '書き込みを止められているため、公開できません',
  limited: '操作が多すぎるため、公開できませんでした。1 分ほど待ってから押してください',
};

const REVOKE: Readonly<Record<FailureReason, string>> = {
  failed: '公開をやめられませんでした。もう一度押してください',
  banned: '書き込みを止められているため、公開をやめられません',
  limited: '操作が多すぎるため、公開をやめられませんでした。1 分ほど待ってから押してください',
};

export const publishFailureWords = (reason: FailureReason): string => PUBLISH[reason];
export const revokeFailureWords = (reason: FailureReason): string => REVOKE[reason];
