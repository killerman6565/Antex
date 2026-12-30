-- Products sold by the piece: the order line keeps the length used, and its quantity stays in metres of cord.
ALTER TABLE ax_order_lines ADD COLUMN IF NOT EXISTS piece_len_cm NUMERIC;
