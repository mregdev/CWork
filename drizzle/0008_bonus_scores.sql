-- Automatic evaluators continue to grade on a 0-100 scale. 42-style bonus
-- results can independently expose a final mark up to 125 without weakening
-- that evaluator contract.
ALTER TABLE evaluations
ADD COLUMN display_score INTEGER CHECK (display_score BETWEEN 0 AND 125);
