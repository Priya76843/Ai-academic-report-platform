import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api/client";
import { queries } from "@/lib/api/queries";
import { useJob } from "@/hooks/useJob";
import { trackJobCreation } from "@/lib/jobs/trackJob";
import { registerJob } from "@/lib/jobs/jobRegistry";

import type {
  AsyncEnvelope,
  Job,
  Source,
} from "@/lib/api/types";

type UploadResponse = {
  source: Source;
  upload?: {
    url: string;
    method: "PUT";
    headers: Record<string, string>;
    expires_at: string;
  };
};

type TrackedJob = {
  sourceId: string;
  jobId: string;
};

function JobWatcher({
  jobId,
  onComplete,
}: {
  jobId: string;
  onComplete: () => void;
}) {
  const { job, done } = useJob(jobId);
  const handled = useRef(false);

  useEffect(() => {
    if (done && !handled.current) {
      handled.current = true;
      onComplete();
    }
  }, [done, onComplete]);

  if (!job) return null;

  return (
    <p className="text-xs text-ink-2">
      {job.status === "QUEUED"
        ? "Waiting to process..."
        : job.status === "RETRYING"
          ? "Retrying processing..."
          : job.status === "FAILED"
            ? job.error?.message || "Processing failed."
            : job.status === "SUCCEEDED"
              ? "Processing completed."
              : job.progress?.step || "Processing your source..."}
    </p>
  );
}

function statusLabel(status: Source["status"]) {
  const labels: Record<Source["status"], string> = {
    UPLOAD_PENDING: "Upload pending",
    UPLOADED: "Uploaded",
    PROCESSING: "Processing",
    READY: "Ready",
    FAILED: "Failed",
    RESOLVING: "Resolving link",
    NEEDS_UPLOAD: "PDF required",
  };

  return labels[status];
}

function formatBytes(bytes: number | null) {
  if (!bytes) return "";
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function SourcesPage() {
  const { projectId = "" } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Research-paper upload controls.
  const fileInput = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  // College-format upload controls are separate from paper uploads.
  const collegeTemplateInput = useRef<HTMLInputElement>(null);
  const collegeTemplateXhrRef = useRef<XMLHttpRequest | null>(null);

  const [collegeTemplateProgress, setCollegeTemplateProgress] =
    useState(0);
  const [collegeTemplateUploading, setCollegeTemplateUploading] =
    useState(false);

  const [message, setMessage] = useState("");
  const [jobIds, setJobIds] = useState<TrackedJob[]>([]);

  const sourcesQuery = useQuery({
    ...queries.sources(projectId),
    enabled: Boolean(projectId),
  });

  const sources = sourcesQuery.data?.items ?? [];

  const collegeFormat = sources.find(
    (source) => source.source_type === "COLLEGE_FORMAT",
  );

  // Restore active jobs after a page reload.
  const jobsQuery = useQuery({
    queryKey: ["project-jobs", projectId],
    queryFn: () =>
      api<Job[]>(`/projects/${projectId}/jobs?active=true`),
    enabled: Boolean(projectId),
    refetchInterval: () =>
      sources.some(
        (source) =>
          source.status === "UPLOADED" ||
          source.status === "PROCESSING",
      )
        ? 3000
        : false,
  });

  // Register restored jobs in the shared AppShell jobs tray.
  useEffect(() => {
    const restoredJobs = jobsQuery.data ?? [];

    for (const job of restoredJobs) {
      registerJob(
        {
          job_id: job.id,
          job_type: job.job_type,
          status: job.status,
        },
        projectId,
      );
    }

    const restoredSourceJobs: TrackedJob[] = restoredJobs
      .filter(
        (job) =>
          job.resource_type?.toLowerCase() === "source" &&
          Boolean(job.resource_id),
      )
      .map((job) => ({
        sourceId: job.resource_id as string,
        jobId: job.id,
      }));

    if (restoredSourceJobs.length > 0) {
      setJobIds((current) => {
        const jobsById = new Map(
          current.map((item) => [item.jobId, item]),
        );

        for (const item of restoredSourceJobs) {
          jobsById.set(item.jobId, item);
        }

        return [...jobsById.values()];
      });
    }
  }, [jobsQuery.data, projectId]);

  const readiness = sourcesQuery.data?.readiness;

  const refreshSources = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["sources", projectId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["project-jobs", projectId],
      }),
    ]);
  };

  const trackedSourceJobs = jobIds.filter((item) =>
    sources.some((source) => source.id === item.sourceId),
  );

  // ----------------------------------------------------------
  // Research-paper PDF upload. Kept separate from college format.
  // ----------------------------------------------------------

  const uploadPdf = async (file?: File) => {
    if (!file || !projectId) return;

    setMessage("");

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setMessage("Please select a PDF file.");
      return;
    }

    if (file.size <= 0 || file.size > 25 * 1024 * 1024) {
      setMessage("The PDF must be greater than 0 bytes and no larger than 25 MB.");
      return;
    }

    setUploading(true);
    setProgress(0);

    try {
      const result = await api<UploadResponse>(
        `/projects/${projectId}/sources`,
        {
          method: "POST",
          body: {
            source_type: "PAPER",
            filename: file.name,
            mime_type: file.type || "application/pdf",
            size_bytes: file.size,
          },
        },
      );

      await refreshSources();

      if (!result.upload) {
        throw new Error("The server did not provide an upload URL.");
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;

        xhr.open(result.upload!.method, result.upload!.url);

        Object.entries(result.upload!.headers).forEach(
          ([key, value]) => {
            xhr.setRequestHeader(key, value);
          },
        );

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setProgress(
              Math.round((event.loaded / event.total) * 100),
            );
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error("Upload interrupted, try again."));
          }
        };

        xhr.onerror = () => {
          reject(new Error("Upload interrupted, try again."));
        };

        xhr.onabort = () => {
          reject(new Error("Upload cancelled."));
        };

        xhr.send(file);
      });

      const job = await api<AsyncEnvelope>(
        `/projects/${projectId}/sources/${result.source.id}/complete`,
        { method: "POST" },
      );

      trackJobCreation(job, projectId);

      setJobIds((current) => [
        ...current.filter((item) => item.jobId !== job.job_id),
        {
          sourceId: result.source.id,
          jobId: job.job_id,
        },
      ]);

      await refreshSources();
      setMessage("PDF uploaded. Processing has started.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Upload interrupted, try again.",
      );

      await refreshSources();
    } finally {
      xhrRef.current = null;
      setUploading(false);
      setProgress(0);

      if (fileInput.current) {
        fileInput.current.value = "";
      }
    }
  };

  const cancelUpload = () => {
    xhrRef.current?.abort();
  };

  // ----------------------------------------------------------
  // College-format PDF/DOCX upload.
  // ----------------------------------------------------------

  const uploadCollegeTemplate = async (file?: File) => {
    if (!file || !projectId) return;

    setMessage("");

    const lowerName = file.name.toLowerCase();
    const isPdf = lowerName.endsWith(".pdf");
    const isDocx = lowerName.endsWith(".docx");

    if (!isPdf && !isDocx) {
      setMessage("Please select a PDF or DOCX college template.");
      return;
    }

    if (file.size <= 0 || file.size > 25 * 1024 * 1024) {
      setMessage(
        "The college template must be greater than 0 bytes and no larger than 25 MB.",
      );
      return;
    }

    if (collegeFormat) {
      setMessage(
        "Remove the current college format before uploading a replacement.",
      );
      return;
    }

    setCollegeTemplateUploading(true);
    setCollegeTemplateProgress(0);

    try {
      const mimeType = isPdf
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

      const result = await api<UploadResponse>(
        `/projects/${projectId}/sources`,
        {
          method: "POST",
          body: {
            source_type: "COLLEGE_FORMAT",
            filename: file.name,
            mime_type: mimeType,
            size_bytes: file.size,
          },
        },
      );

      if (!result.upload) {
        throw new Error("The server did not provide an upload URL.");
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        collegeTemplateXhrRef.current = xhr;

        xhr.open(result.upload!.method, result.upload!.url);

        Object.entries(result.upload!.headers).forEach(
          ([key, value]) => {
            xhr.setRequestHeader(key, value);
          },
        );

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setCollegeTemplateProgress(
              Math.round((event.loaded / event.total) * 100),
            );
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error("College template upload failed."));
          }
        };

        xhr.onerror = () => {
          reject(new Error("College template upload failed."));
        };

        xhr.onabort = () => {
          reject(new Error("College template upload cancelled."));
        };

        xhr.send(file);
      });

      const job = await api<AsyncEnvelope>(
        `/projects/${projectId}/sources/${result.source.id}/complete`,
        { method: "POST" },
      );

      trackJobCreation(job, projectId);

      setJobIds((current) => [
        ...current.filter((item) => item.jobId !== job.job_id),
        {
          sourceId: result.source.id,
          jobId: job.job_id,
        },
      ]);

      await refreshSources();
      setMessage("College template uploaded. Processing has started.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not upload college template.",
      );

      await refreshSources();
    } finally {
      collegeTemplateXhrRef.current = null;
      setCollegeTemplateUploading(false);
      setCollegeTemplateProgress(0);

      if (collegeTemplateInput.current) {
        collegeTemplateInput.current.value = "";
      }
    }
  };

  const cancelCollegeTemplateUpload = () => {
    collegeTemplateXhrRef.current?.abort();
  };

  // ----------------------------------------------------------
  // Built-in generic academic report format.
  // ----------------------------------------------------------

  const selectTemplate = async () => {
    if (!projectId) return;

    if (collegeFormat) {
      setMessage(
        "Remove the current college format before switching formats.",
      );
      return;
    }

    setMessage("");

    try {
      await api<Source>(`/projects/${projectId}/template/select`, {
        method: "POST",
        body: {
          template_key: "generic_engineering_project_report_v1",
        },
      });

      await refreshSources();
      setMessage("Generic academic report format selected successfully.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not select the generic template.",
      );
    }
  };

  // ----------------------------------------------------------
  // Source deletion.
  // ----------------------------------------------------------

  const deleteSource = async (sourceId: string) => {
    if (!window.confirm("Remove this source from the project?")) {
      return;
    }

    try {
      await api<void>(
        `/projects/${projectId}/sources/${sourceId}`,
        { method: "DELETE" },
      );

      setJobIds((current) =>
        current.filter((item) => item.sourceId !== sourceId),
      );

      await refreshSources();
      setMessage("Source removed. You can now choose another format.");
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "SOURCE_IN_USE"
      ) {
        setMessage(
          "This source is cited by an approved report section and cannot be removed.",
        );
      } else {
        setMessage(
          error instanceof Error
            ? error.message
            : "Could not remove source.",
        );
      }
    }
  };

  const paperCount = sources.filter(
    (source) =>
      (source.source_type === "PAPER" ||
        source.source_type === "PAPER_LINK") &&
      source.status === "READY",
  ).length;

  if (!projectId) {
    return <main className="p-6">Project ID is missing.</main>;
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 bg-canvas p-6">
      <header>
        <p className="text-sm font-medium text-ink-2">
          Project setup / Sources
        </p>

        <h1 className="mt-2 text-3xl font-semibold text-ink">
          Sources &amp; Evidence
        </h1>

        <p className="mt-2 text-ink-2">
          Upload research papers and choose your college-prescribed or
          generic report format.
        </p>
      </header>

      {message && (
        <div
          role="status"
          className="rounded-lg border border-line bg-surface-2 p-3 text-sm text-ink"
        >
          {message}
        </div>
      )}

      {sourcesQuery.isLoading && (
        <p className="text-sm text-ink-2">
          Loading your sources...
        </p>
      )}

      {sourcesQuery.isError && (
        <div className="rounded-lg border border-err bg-err-soft p-4 text-sm text-err">
          Could not load sources. Please refresh the page.

          <button
            type="button"
            className="ml-3 font-semibold underline"
            onClick={() => void sourcesQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      <section className="grid gap-4 md:grid-cols-2">
        {/* College format */}
        <div className="rounded-xl border border-line bg-surface p-5">
          <h2 className="text-lg font-semibold text-ink">
            College format
          </h2>

          <p className="mt-2 text-sm text-ink-2">
            Upload your college-prescribed report format, or use the
            built-in generic academic report template.
          </p>

          {collegeFormat ? (
            <div className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
              <p className="font-medium text-ink">
                {collegeFormat.filename ||
                  collegeFormat.label ||
                  "Selected college format"}
              </p>

              <p className="mt-1 text-xs text-ink-2">
                {statusLabel(collegeFormat.status)}
              </p>

              {collegeFormat.status === "PROCESSING" && (
                <p className="mt-2 text-xs text-ink-2">
                  Your college format is being processed.
                </p>
              )}

              {collegeFormat.status === "FAILED" && (
                <p className="mt-2 text-xs text-err">
                  Processing failed. Remove this format and try again.
                </p>
              )}

              <button
                type="button"
                onClick={() => void deleteSource(collegeFormat.id)}
                disabled={collegeTemplateUploading}
                className="mt-3 text-sm font-medium text-err hover:underline disabled:opacity-50"
              >
                Remove current format
              </button>
            </div>
          ) : (
            <>
              <label className="mt-4 block text-sm font-medium text-ink">
                Upload college template
              </label>

              <input
                ref={collegeTemplateInput}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                disabled={collegeTemplateUploading}
                className="mt-2 block w-full text-sm text-ink-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:font-medium"
                onChange={(event) =>
                  void uploadCollegeTemplate(event.target.files?.[0])
                }
              />

              <p className="mt-2 text-xs text-ink-3">
                Accepted formats: PDF or DOCX · Maximum size: 25 MB
              </p>

              {collegeTemplateUploading && (
                <div className="mt-4 space-y-2">
                  <div
                    role="progressbar"
                    aria-label="College template upload progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={collegeTemplateProgress}
                    className="h-2 overflow-hidden rounded-full bg-surface-2"
                  >
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{
                        width: `${collegeTemplateProgress}%`,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-ink-2">
                    <span>
                      Uploading: {collegeTemplateProgress}%
                    </span>

                    <button
                      type="button"
                      onClick={cancelCollegeTemplateUpload}
                      className="font-semibold text-err"
                    >
                      Cancel upload
                    </button>
                  </div>
                </div>
              )}

              <div className="my-5 border-t border-line" />

              <h3 className="font-medium text-ink">
                Don't have a college template?
              </h3>

              <p className="mt-1 text-sm text-ink-2">
                Use the generic academic report structure containing a
                cover page, certificate, declaration, acknowledgement,
                abstract, table of contents, five chapters, references,
                and appendix.
              </p>

              <button
                type="button"
                disabled={collegeTemplateUploading}
                onClick={() => void selectTemplate()}
                className="mt-3 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                Use generic template
              </button>
            </>
          )}
        </div>

        {/* Research papers - existing upload flow */}
        <div className="rounded-xl border border-line bg-surface p-5">
          <h2 className="text-lg font-semibold text-ink">
            Research papers
          </h2>

          <p className="mt-2 text-sm text-ink-2">
            Upload PDF papers as supporting evidence. Maximum file size:
            25 MB.
          </p>

          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            disabled={uploading}
            className="mt-4 block w-full text-sm text-ink-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:font-medium"
            onChange={(event) =>
              void uploadPdf(event.target.files?.[0])
            }
          />

          {uploading && (
            <div className="mt-4 space-y-2">
              <div
                role="progressbar"
                aria-label="PDF upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className="h-2 overflow-hidden rounded-full bg-surface-2"
              >
                <div
                  className="h-full rounded-full bg-accent transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-ink-2">
                <span>Uploading: {progress}%</span>

                <button
                  type="button"
                  onClick={cancelUpload}
                  className="font-semibold text-err"
                >
                  Cancel upload
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Source code */}
        <div className="rounded-xl border border-line bg-surface p-5">
          <h2 className="text-lg font-semibold text-ink">
            Source code
          </h2>

          <p className="mt-2 text-sm text-ink-2">
            Add project code for static inspection. Code is never executed.
          </p>

        </div>

        {/* Screenshots */}
        <div className="rounded-xl border border-line bg-surface p-5">
          <h2 className="text-lg font-semibold text-ink">
            Screenshots
          </h2>

          <p className="mt-2 text-sm text-ink-2">
            Add application screenshots as supporting evidence.
          </p>

        </div>
      </section>

      {/* Uploaded sources */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-ink">
            Uploaded sources
          </h2>

          <span className="text-sm text-ink-2">
            {sources.length} source{sources.length === 1 ? "" : "s"}
          </span>
        </div>

        {sources.length === 0 && !sourcesQuery.isLoading && (
          <div className="rounded-xl border border-dashed border-line p-8 text-center">
            <p className="font-medium text-ink">
              No sources added yet
            </p>

            <p className="mt-1 text-sm text-ink-2">
              Upload a research paper or choose a report format to get
              started.
            </p>
          </div>
        )}

        {sources.map((source) => (
          <article
            key={source.id}
            className="rounded-xl border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-all font-medium text-ink">
                  {source.filename ||
                    source.label ||
                    source.source_type}
                </p>

                <p className="mt-1 text-xs text-ink-2">
                  {source.source_type} · {formatBytes(source.size_bytes)}
                </p>
              </div>

              <span className="rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-ink">
                {statusLabel(source.status)}
              </span>
            </div>

            {source.status === "PROCESSING" && (
              <p className="mt-2 text-sm text-ink-2">
                Processing source...
              </p>
            )}

            {source.status === "UPLOADED" && (
              <p className="mt-2 text-sm text-accent">
                Your file has been uploaded and is waiting for processing
                to begin.
              </p>
            )}

            {trackedSourceJobs
              .filter((item) => item.sourceId === source.id)
              .map((item) => (
                <div key={item.jobId} className="mt-2">
                  <JobWatcher
                    jobId={item.jobId}
                    onComplete={() => void refreshSources()}
                  />
                </div>
              ))}

            {source.status === "READY" && (
              <div className="mt-3 rounded-lg bg-surface-2 p-3 text-sm text-ink">
                {source.source_type === "PAPER" &&
                typeof source.summary === "object" &&
                source.summary !== null ? (
                  <>
                    <p className="font-medium">
                      {String(
                        (source.summary as { title?: unknown }).title ??
                          "Paper processed",
                      )}
                    </p>

                    <p className="mt-1 text-xs text-ink-2">
                      Pages:{" "}
                      {String(
                        (source.summary as { page_count?: unknown })
                          .page_count ?? "—",
                      )}
                      {" · "}
                      Passages:{" "}
                      {String(
                        (source.summary as { passage_count?: unknown })
                          .passage_count ?? "—",
                      )}
                    </p>
                  </>
                ) : source.source_type === "COLLEGE_FORMAT" ? (
                  <p>College report format is ready to use.</p>
                ) : (
                  <p>Source processed successfully.</p>
                )}
              </div>
            )}

            {source.status === "FAILED" && (
              <div className="mt-3 rounded-lg bg-err-soft p-3 text-sm text-err">
                <p className="font-medium">
                  {source.error?.category || "Processing failed"}
                </p>

                <p className="mt-1">
                  {source.error?.message ||
                    "Processing could not be completed."}
                </p>

                <p className="mt-1 text-xs">
                  Remove this source, then upload it again. Automatic
                  retry is not available in Slice 1.
                </p>
              </div>
            )}

            {source.status === "UPLOAD_PENDING" && (
              <p className="mt-2 text-sm text-accent">
                Upload was not completed. Remove this entry if necessary
                and upload the file again.
              </p>
            )}

            {source.status === "RESOLVING" && (
              <p className="mt-2 text-sm text-accent">
                The source link is being checked. Link processing is
                available in Slice 2.
              </p>
            )}

            {source.status === "NEEDS_UPLOAD" && (
              <p className="mt-2 text-sm text-accent">
                A PDF file is required for this source. Attaching a PDF to
                an existing link will be available in Slice 2.
              </p>
            )}

            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => void deleteSource(source.id)}
                className="text-sm font-medium text-err hover:underline"
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <div className="text-sm text-ink-2">
          {readiness?.format_ready
            ? "College format is ready."
            : "Choose a college template or select the generic format to continue."}

          <p className="text-xs text-ink-3">
            {readiness?.paper_ready_count ?? paperCount} usable research
            paper(s) ready.
          </p>
        </div>

        <button
          type="button"
          disabled={!readiness?.can_continue_to_plan}
          onClick={() => navigate(`/projects/${projectId}/plan`)}
          className="rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          Continue to plan
        </button>
      </footer>
    </main>
  );
}