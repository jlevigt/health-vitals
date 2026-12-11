-- Track extraction prompt and deterministic normalizer versions for reproducibility
ALTER TABLE llm_requests
  ADD COLUMN IF NOT EXISTS prompt_version VARCHAR(50),
  ADD COLUMN IF NOT EXISTS normalizer_version VARCHAR(50);
