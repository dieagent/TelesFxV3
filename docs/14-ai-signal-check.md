# AI signal check

The AI reviews signals that the rules already made. It never makes a signal and never changes entry, stop or targets: its answer has no field for a number other than its confidence.

## Keys (Vercel > teles-fx-v3 > Settings > Environment Variables, Production)
Any of: `GROQ_API_KEY`, `GEMINI_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MISTRAL_API_KEY`, or `AI_CUSTOM_BASE_URL` + `AI_CUSTOM_API_KEY` + `AI_CUSTOM_MODEL`. The first three found are used (`AI_REVIEW_MAX_MODELS`, order with `AI_REVIEW_PROVIDERS`). A model name can be set per provider with `AI_REVIEW_MODEL_<PROVIDER>`. A redeploy is needed after adding keys.

## Modes (owner panel > Markets > AI signal check)
- Watch only (default once a key exists): all models are asked at the same time, right after the signal is posted, so it never slows a post; the answer is saved.
- Filter: a signal is held back when most models that answered say skip (two answers needed when two or more keys are set). A held-back setup is not asked again for 4 hours (20 for daily strategies). A tie or no answer keeps the signal. At most two reviews per market in one tick; with no key, nothing runs.
- Off.

## What the model sees
Market, strategy, direction, levels, reward to risk, spread share of the stop, weekday and hour (no date), the engine's readings, high-impact calendar for 24 hours, six latest headlines, and for coins the Fear and Greed index (alternative.me). Never the result.

## Testing
- Live: the screen splits closed signals by AI take and AI skip. Use the filter only if AI take clearly beats AI skip after at least 30, better 100, closed signals.
- Past check: reviews closed signals as if new, without date, result or the news of that time. A first look only.
- Records live in `ai_drafts` (kind `signal_review`) and `ai_usage_logs` (task `signal_review`). No database change.

Research behind the design: /mnt/project-files/teles-fx-v3/ai-team-2027-01-01/research.md (project files, not in the repo).
