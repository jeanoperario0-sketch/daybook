import { createId, parseLocalDate } from '@daybook/core';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';

/**
 * `/journal/new`: gives the entry its id up front and opens it at its own
 * address, so the address never changes after the first save and a repeated
 * save cannot create a second entry.
 */
export default function JournalNewEntryPage() {
  const [params] = useSearchParams();
  const [id] = useState(() => createId<'journal-entry'>());
  const date = parseLocalDate(params.get('date') ?? '');
  return <Navigate replace to={`/journal/${id}?new=1${date ? `&date=${date}` : ''}`} />;
}
