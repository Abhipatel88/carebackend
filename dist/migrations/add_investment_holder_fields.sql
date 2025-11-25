-- Migration: Add investment holder name to investments table
-- This allows investments to be made under a different person's name while maintaining client relationship

ALTER TABLE public.investments 
ADD COLUMN investment_holder_name VARCHAR(255);

-- Add comment to explain the new field
COMMENT ON COLUMN public.investments.investment_holder_name IS 'Name of the person under whose name the investment is made (can be different from client)';

-- Create index for investment holder name for faster searches
CREATE INDEX IF NOT EXISTS idx_investments_holder_name ON public.investments USING btree (investment_holder_name);