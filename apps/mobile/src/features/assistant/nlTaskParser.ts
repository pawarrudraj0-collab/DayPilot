import { z } from 'zod';

import { createSyncApiClient, getAccessToken, type SyncApiClient } from '@/data/sync';
import {
  isMultiClauseQuickCapture,
  parseQuickCaptureLine,
  splitQuickCaptureClauses,
} from '@/features/shared/quickCaptureParser';
import type { SaveTaskInput } from '@/state/routineStore';

export const aiTaskProposalSchema = z.object({
  title: z.string().trim().min(1).max(160),
  estimated_minutes: z.number().int().min(5).max(480),
  priority_level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(2),
  deadline_at: z.string().nullable().optional(),
  category: z.string().max(64).nullable().optional(),
  is_fixed: z.boolean().default(false),
  fixed_start_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
  recurrence_frequency: z.enum(['daily', 'weekly']).nullable().optional(),
});

export const aiParseTaskResponseSchema = z.object({
  status: z.enum(['ok', 'fallback']),
  proposal: aiTaskProposalSchema.nullable().optional(),
  reason: z.string().nullable().optional(),
});

export type AiTaskProposalDto = z.infer<typeof aiTaskProposalSchema>;

export interface ParseNlTaskResult {
  ok: boolean;
  proposalInput: SaveTaskInput | null;
  fallbackReason: string | null;
}

export function mapProposalDtoToSaveTaskInput(dto: AiTaskProposalDto): SaveTaskInput {
  return {
    title: dto.title,
    estimatedMinutes: dto.estimated_minutes,
    priorityLevel: dto.priority_level,
    category: dto.category ?? undefined,
    deadlineAt: dto.deadline_at ?? null,
    isFixed: dto.is_fixed,
    fixedStartTime: dto.is_fixed && dto.fixed_start_time ? dto.fixed_start_time : undefined,
    recurrence: dto.recurrence_frequency
      ? { enabled: true, frequency: dto.recurrence_frequency }
      : undefined,
  };
}

export function validateAiParseTaskResponse(raw: unknown): ParseNlTaskResult {
  const parsed = aiParseTaskResponseSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      proposalInput: null,
      fallbackReason: 'AI response failed schema validation; please use manual entry.',
    };
  }

  if (parsed.data.status !== 'ok' || !parsed.data.proposal) {
    return {
      ok: false,
      proposalInput: null,
      fallbackReason:
        parsed.data.reason ?? 'AI parser returned a fallback; please use manual entry.',
    };
  }

  return {
    ok: true,
    proposalInput: mapProposalDtoToSaveTaskInput(parsed.data.proposal),
    fallbackReason: null,
  };
}

export async function parseNaturalLanguageTask(params: {
  text: string;
  timezone: string;
  referenceDate?: string;
  token?: string | null;
  apiClient?: SyncApiClient;
}): Promise<ParseNlTaskResult> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return {
      ok: false,
      proposalInput: null,
      fallbackReason: 'Enter a task description first.',
    };
  }

  try {
    const token = params.token !== undefined ? params.token : await getAccessToken();
    if (!token) {
      return {
        ok: false,
        proposalInput: null,
        fallbackReason: 'Offline or signed out — AI capture unavailable. Use manual "+ Add" instead.',
      };
    }

    const client = params.apiClient ?? createSyncApiClient();
    if (!client.parseTaskWithAi) {
      return {
        ok: false,
        proposalInput: null,
        fallbackReason: 'AI client is not configured; use manual "+ Add".',
      };
    }

    const raw = await client.parseTaskWithAi(token, {
      text: trimmed,
      timezone: params.timezone,
      reference_date: params.referenceDate,
    });
    return validateAiParseTaskResponse(raw);
  } catch (err) {
    return {
      ok: false,
      proposalInput: null,
      fallbackReason:
        err instanceof Error
          ? `AI unavailable (${err.message}). Use manual "+ Add".`
          : 'AI unavailable. Use manual "+ Add".',
    };
  }
}

export async function parseQuickCaptureSmart(params: {
  text: string;
  timezone: string;
  referenceDate?: string;
  token?: string | null;
  apiClient?: SyncApiClient;
}): Promise<{ items: SaveTaskInput[]; usedAi: boolean }> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return { items: [], usedAi: false };
  }

  if (!isMultiClauseQuickCapture(trimmed)) {
    const single = parseQuickCaptureLine(trimmed);
    return { items: single ? [single] : [], usedAi: false };
  }

  const token = params.token !== undefined ? params.token : await getAccessToken();
  const offlineClauses = splitQuickCaptureClauses(trimmed);

  if (!token) {
    return { items: offlineClauses, usedAi: false };
  }

  const clauses = trimmed
    .split(/(?:,|;|\band\b|\bthen\b)/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const aiItems: SaveTaskInput[] = [];
  let usedAi = false;

  for (const clause of clauses) {
    const aiRes = await parseNaturalLanguageTask({
      text: clause,
      timezone: params.timezone,
      referenceDate: params.referenceDate,
      token,
      apiClient: params.apiClient,
    });
    if (aiRes.ok && aiRes.proposalInput) {
      aiItems.push({ ...aiRes.proposalInput, loudReminder: true });
      usedAi = true;
    } else {
      const localFallback = parseQuickCaptureLine(clause);
      if (localFallback) {
        aiItems.push(localFallback);
      }
    }
  }

  return {
    items: aiItems.length > 0 ? aiItems : offlineClauses,
    usedAi,
  };
}
