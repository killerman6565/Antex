-- Bill allocations are now the cost categories in Costing settings (so a bill feeds the factory minute rate). The kinds used when the list was fixed are moved to their cost line.
UPDATE invoice_lines SET alloc_kind = 'l3' WHERE alloc_kind = 'rent_rates';
UPDATE invoice_lines SET alloc_kind = 'o6' WHERE alloc_kind = 'insurance';
UPDATE invoice_lines SET alloc_kind = 'l5' WHERE alloc_kind = 'repairs';
UPDATE invoice_lines SET alloc_kind = 'o5' WHERE alloc_kind = 'transport';
UPDATE invoice_lines SET alloc_kind = 'o1' WHERE alloc_kind = 'professional';
UPDATE invoice_lines SET alloc_kind = 'l6' WHERE alloc_kind = 'other';
