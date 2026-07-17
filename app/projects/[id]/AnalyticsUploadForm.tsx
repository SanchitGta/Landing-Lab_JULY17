'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export default function AnalyticsUploadForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMissingColumns([]);
    setSuccess(null);

    const form = e.currentTarget;
    const file = new FormData(form).get('file');
    if (!(file instanceof File) || file.size === 0) {
      setError('Choose a CSV or JSON file to upload.');
      setSubmitting(false);
      return;
    }

    const body = new FormData();
    body.append('file', file);

    const res = await fetch(`/api/projects/${projectId}/analytics`, {
      method: 'POST',
      body,
    });
    const parsed = await res.json();

    if (!res.ok) {
      setError(parsed.error);
      setMissingColumns(parsed.missingColumns ?? []);
      setSubmitting(false);
      return;
    }

    setSuccess(`Uploaded ${parsed.upload.filename} — ${parsed.upload.pageCount} pages, ${parsed.upload.eventCount} events.`);
    setSubmitting(false);
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit}>
      {error && (
        <>
          <p className="error">{error}</p>
          {missingColumns.length > 0 && (
            <ul>
              {missingColumns.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {success && <p className="success">{success}</p>}
      <input type="file" name="file" accept=".csv,.json" required />
      <button type="submit" disabled={submitting}>
        {submitting ? 'Uploading…' : 'Upload analytics'}
      </button>
    </form>
  );
}
