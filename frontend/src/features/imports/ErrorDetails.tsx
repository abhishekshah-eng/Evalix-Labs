import { Banner } from "@/components/ui/Banner";
/** An API error with its per-field validation messages. */
export function ErrorDetails({ error }: { error: unknown }) {
  const details = (error as { details?: { errors?: string[] } }).details;
  return (
    <Banner tone="error" compact>
      <div className="font-medium">{(error as Error).message}</div>
      {details?.errors && (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {details.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </Banner>
  );
}
