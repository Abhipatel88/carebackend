-- Fix certificate generation to use investment_holder_name when available

CREATE OR REPLACE FUNCTION generate_certificate(investment_uuid uuid)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
    cert_number text;
    template_record RECORD;
    investment_record RECORD;
    client_name text;
    final_content text;
    cert_id uuid;
    amount_words text;
    monthly_interest_words text;
    investment_plan_type text;
BEGIN
    cert_number := 'CERT' || TO_CHAR(NOW(), 'YYYY') || LPAD(EXTRACT(DOY FROM NOW())::text, 3, '0') || LPAD((EXTRACT(EPOCH FROM NOW())::bigint % 10000)::text, 4, '0');
    
    SELECT 
        i.*,
        CONCAT(c.first_name, ' ', COALESCE(c.last_name, '')) as client_full_name
    INTO investment_record
    FROM investments i 
    JOIN clients c ON i.client_id = c.id 
    WHERE i.id = investment_uuid;
    
    IF NOT FOUND THEN 
        RAISE EXCEPTION 'Investment not found with ID: %', investment_uuid; 
    END IF;
    
    -- Use investment_holder_name if available, otherwise use client name
    client_name := COALESCE(
        NULLIF(TRIM(investment_record.investment_holder_name), ''), 
        TRIM(investment_record.client_full_name)
    );
    
    investment_plan_type := COALESCE(investment_record.plan_type, 'plan_a');
    
    -- Convert to words
    amount_words := number_to_words_indian(investment_record.amount) || ' Only';
    monthly_interest_words := number_to_words_indian(investment_record.monthly_interest) || ' Only';
    
    -- Get template
    SELECT * INTO template_record 
    FROM certificate_templates 
    WHERE is_active = true 
    AND plan_type = investment_plan_type
    LIMIT 1;
    
    IF NOT FOUND THEN
        SELECT * INTO template_record 
        FROM certificate_templates 
        WHERE template_name LIKE '%Plan A%' AND is_active = true
        LIMIT 1;
    END IF;
    
    IF NOT FOUND THEN 
        RAISE EXCEPTION 'No template found'; 
    END IF;
    
    -- Replace variables
    final_content := template_record.html_content;
    final_content := REPLACE(final_content, '{client_name}', client_name);
    final_content := REPLACE(final_content, '{amount_invested}', investment_record.amount::text);
    final_content := REPLACE(final_content, '{amount_in_words}', amount_words);
    final_content := REPLACE(final_content, '{investment_code}', investment_record.investment_code);
    final_content := REPLACE(final_content, '{start_date}', TO_CHAR(investment_record.start_date, 'DD/MM/YYYY'));
    final_content := REPLACE(final_content, '{monthly_interest}', investment_record.monthly_interest::text);
    final_content := REPLACE(final_content, '{monthly_interest_in_words}', monthly_interest_words);
    final_content := REPLACE(final_content, '{certificate_number}', cert_number);
    final_content := REPLACE(final_content, '{generated_date}', TO_CHAR(NOW(), 'DD/MM/YYYY'));
    final_content := REPLACE(final_content, '{start_month}', TO_CHAR(investment_record.start_date + INTERVAL '1 month', 'Month YYYY'));
    final_content := REPLACE(final_content, '{tenure_months}', '38');
    
    INSERT INTO certificates (
        certificate_number,
        investment_id,
        template_id,
        client_name,
        generated_html
    ) VALUES (
        cert_number,
        investment_uuid,
        template_record.id,
        client_name,
        final_content
    ) RETURNING id INTO cert_id;
    
    RETURN cert_id;
END;
$$;