import {
  eventProblem,
  type CalendarEvent,
  type CalendarEventContent,
  type CalendarEventId,
  type Clock,
  type LocalDate,
} from '@daybook/core';
import type { EventRepository } from '@daybook/repositories';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

/**
 * Calendar events created by the person. Linked records (journal entries,
 * tasks, moods, habits, milestones) are read from their own modules and
 * shown beside these; they are never copied into events.
 */
export class EventService extends ModuleService {
  readonly #repository: EventRepository;

  constructor(repository: EventRepository, clock: Clock) {
    super(clock);
    this.#repository = repository;
  }

  range(from: LocalDate, to: LocalDate): Promise<readonly CalendarEvent[]> {
    return this.#repository.range(from, to);
  }

  get(id: CalendarEventId): Promise<CalendarEvent | undefined> {
    return this.#repository.get(id);
  }

  async create(
    id: CalendarEventId,
    content: CalendarEventContent,
  ): Promise<ServiceResult<CalendarEvent>> {
    const problem = eventProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.create({ id, ...content }, this.now()));
  }

  async update(
    id: CalendarEventId,
    expectedVersion: number,
    content: CalendarEventContent,
  ): Promise<ServiceResult<CalendarEvent>> {
    const problem = eventProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.update(id, expectedVersion, content, this.now()));
  }

  remove(id: CalendarEventId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.remove(id, this.now()));
  }

  restore(id: CalendarEventId): Promise<ServiceResult<CalendarEvent>> {
    return this.write(() => this.#repository.restore(id, this.now()));
  }

  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.now());
    if (purged > 0) this.changed();
    return purged;
  }
}
