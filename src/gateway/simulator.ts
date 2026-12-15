import { randomInt } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

export type GatewayOutcome = 'approved' | 'declined';

export interface GatewayPlan {
  outcome: GatewayOutcome;
  delayMs: number;
}

export interface CardDecision {
  outcome: GatewayOutcome;
  minDelayMs: number;
  maxDelayMs: number;
}

const FAST_MIN_MS = 2_000;
const FAST_MAX_MS = 5_000;
const SLOW_MIN_MS = 30_000;
const SLOW_MAX_MS = 40_000;

export function decideCard(cardNumber: string): CardDecision {
  if (cardNumber.endsWith('0001')) {
    return {
      outcome: 'approved',
      minDelayMs: FAST_MIN_MS,
      maxDelayMs: FAST_MAX_MS,
    };
  }
  if (cardNumber.endsWith('0002')) {
    return {
      outcome: 'declined',
      minDelayMs: FAST_MIN_MS,
      maxDelayMs: FAST_MAX_MS,
    };
  }
  if (cardNumber.endsWith('0003')) {
    return {
      outcome: 'approved',
      minDelayMs: SLOW_MIN_MS,
      maxDelayMs: SLOW_MAX_MS,
    };
  }
  if (cardNumber.endsWith('0004')) {
    return {
      outcome: 'declined',
      minDelayMs: SLOW_MIN_MS,
      maxDelayMs: SLOW_MAX_MS,
    };
  }

  return {
    outcome: 'declined',
    minDelayMs: FAST_MIN_MS,
    maxDelayMs: FAST_MAX_MS,
  };
}

export function planGateway(
  cardNumber: string,
  scale: number,
  drawDelay: (minMs: number, maxMs: number) => number = (minMs, maxMs) =>
    randomInt(minMs, maxMs + 1),
): GatewayPlan {
  const decision = decideCard(cardNumber);
  const minMs = Math.max(1, Math.round(decision.minDelayMs * scale));
  const maxMs = Math.max(minMs, Math.round(decision.maxDelayMs * scale));

  return {
    outcome: decision.outcome,
    delayMs: drawDelay(minMs, maxMs),
  };
}

export class SimulatedGateway {
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly pool: Pool,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  schedule(ticketId: string, plan: GatewayPlan): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.applyResult(ticketId, plan.outcome);
    }, plan.delayMs);
    timer.unref();
    this.timers.add(timer);
  }

  close(): void {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private async applyResult(
    ticketId: string,
    outcome: GatewayOutcome,
  ): Promise<void> {
    const status = outcome === 'approved' ? 'confirmed' : 'declined';

    try {
      const result = await this.pool.query(
        `UPDATE tickets
            SET status = $1
          WHERE id = $2
            AND status = 'pending'`,
        [status, ticketId],
      );
      this.logger?.info(
        { ticketId, status, rowCount: result.rowCount },
        'Callback do gateway processado',
      );
    } catch (error) {
      this.logger?.error(
        { err: error, ticketId },
        'Falha ao processar callback do gateway',
      );
    }
  }
}
