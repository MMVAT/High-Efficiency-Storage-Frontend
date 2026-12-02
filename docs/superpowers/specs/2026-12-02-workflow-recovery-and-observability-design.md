# HistoCodec Studio workflow recovery and observability

## Intent

Make failed or interrupted Patch and WSI tasks easier to understand and recover while keeping the current V20 and V11 inference contracts, account ownership rules, task URLs, and deployment entry point intact.

The first delivery focuses on the point where the current interface creates the most avoidable work. A failed task keeps its generated artifacts, but the user must manually find the input panel and reconstruct the submission. The interface also exposes stage text visually without giving assistive technology a concise, deduplicated status update.

## Goals

- Give a failed task a direct recovery action that returns the user to the correct input mode and preserves the recoverable input reference.
- Keep the existing artifact browsing path available after failure.
- Announce meaningful task changes once when status, stage, processed count, or error changes.
- Keep keyboard focus, mobile drawer behavior, and reduced-motion behavior correct.
- Expose a clear distinction between the service being reachable and the inference model being ready.
- Add stable backend error metadata without removing existing response fields.
- Preserve V20 model loading, V20 task payloads, V11 compatibility, account isolation, and existing public URLs.

## Non-goals

- No change to model architecture, checkpoint selection, latent format, feature schema, or reconstruction mathematics.
- No automatic resubmission, silent retry of GPU work, or deletion of failed task artifacts.
- No new spatial-proteomics inference implementation. Its capability remains read-only and `reserved`.
- No broad rewrite of the existing frontend design system or backend HTTP server.

## Approaches considered

### A. Workflow recovery first, then delivery and service diagnostics

Add a task recovery action, a deduplicated live status region, and a small health-state distinction first. Follow with a result delivery bar and request-correlated backend errors in later slices. This keeps each change reviewable and addresses the most immediate user friction without changing task semantics.

### B. Results delivery first

Start with task timestamps, copyable task/report identifiers, and explicit download descriptions. This improves handoff and reproducibility with little backend risk, but leaves failed-task recovery and status feedback unresolved.

### C. Backend observability first

Add request IDs, structured error fields, readiness states, and log timing before changing the UI. This strengthens operations, but offers little immediate improvement to a researcher trying to recover a failed WSI submission.

The recommended approach is A, followed by the useful parts of B and C. The first implementation slice is the recovery and status work described below.

## First implementation slice

### Frontend

- Add a recovery action to the existing task error surface.
- Reuse the current task input component and mobile drawer state instead of introducing a second submission flow.
- For Patch tasks, restore the available local file selection when the browser still owns it. If the file is unavailable after reload, focus the upload control and explain that the file must be selected again.
- For WSI tasks, restore the manifest path and patch-limit fields from the task snapshot when available.
- Keep the action keyboard accessible and return focus to the relevant input.
- Add a visually-hidden `aria-live="polite"` region whose message changes only when the task name, status, stage, processed count, or error changes.

### Backend

- Extend `/health` with `schema_version`, `service_status`, and `inference_status` while retaining `ok`, `model_loaded`, `architecture_version`, `downstream_configured`, and `modules`.
- Preserve the distinction between a reachable HTTP service and a model that has not yet been loaded. V20 loading remains lazy.
- Add stable error metadata to task and HTTP error payloads where the existing code already has a failure boundary. Preserve the existing human-readable `error` field.
- Use `server_restarted` for restored interrupted tasks. Classify validation, source, model, export, and authentication failures only where the root cause is already known.

## Validation

- Add failing tests before each production behavior change.
- Add Playwright coverage for failed Patch and WSI recovery, keyboard focus, mobile drawer behavior, and deduplicated status announcements.
- Add backend tests for health readiness fields, preserved legacy fields, and stable task error metadata.
- Run the frontend production build and the relevant Playwright suite.
- Run backend HTTP and workflow regression tests with the repository's test environment.
- Copy the verified frontend `dist` into `demo/frontend/dist` and compare file hashes.
- Check the live 8766 service without submitting GPU work.

## External references

- GitHub Primer informs accessible navigation and status semantics.
- MLflow and Weights & Biases inform task state, artifact handoff, and experiment traceability.

## Decisions made for this project

- The first slice is intentionally limited to recovery, status communication, and readiness metadata.
- Existing task IDs, artifact URLs, and account authorization remain the source of truth.
- The current local backup remains the rollback point for the complete pre-optimization tree.
