-- URGENTE: generate_order_number() rompía la carga de pedidos nuevos al
-- llegar a PED-9999.
--
-- Causa: LPAD(string, length) en Postgres, cuando el string ya es más largo
-- que `length`, lo TRUNCA en vez de dejarlo como está. Con 9999 pedidos
-- cargados, next_num daba 10000 (5 dígitos) y LPAD(..., 4, '0') lo cortaba a
-- "1000" — un número YA USADO — así que cualquier alta de pedido fallaba por
-- unique constraint en orders.order_number.
--
-- Fix: LPAD(next_num::TEXT, GREATEST(4, LENGTH(next_num::TEXT)), '0') nunca
-- trunca (el ancho pedido siempre es >= al largo real), y el regex pasa de
-- exigir EXACTAMENTE 4 dígitos a aceptar cualquier cantidad, para que una vez
-- que aparezcan pedidos de 5 dígitos (PED-10000 en adelante) se sigan
-- contando al calcular el próximo número.
--
-- Mismo arreglo preventivo en customer code, nota de crédito y nota de
-- débito: comparten la misma función y van a pegar el mismo techo más
-- adelante (hoy están lejos de 9999, pero el bug es idéntico).

CREATE OR REPLACE FUNCTION generate_order_number()
RETURNS TEXT AS $$
DECLARE
  next_num INTEGER;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(order_number FROM 5) AS INTEGER)), 0) + 1
  INTO next_num
  FROM public.orders
  WHERE order_number ~ '^PED-[0-9]+$';

  RETURN 'PED-' || LPAD(next_num::TEXT, GREATEST(4, LENGTH(next_num::TEXT)), '0');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION generate_customer_code()
RETURNS TEXT AS $$
DECLARE
  next_num INTEGER;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(code FROM 5) AS INTEGER)), 0) + 1
  INTO next_num
  FROM public.customers
  WHERE code ~ '^CLI-[0-9]+$';

  RETURN 'CLI-' || LPAD(next_num::TEXT, GREATEST(4, LENGTH(next_num::TEXT)), '0');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.generate_credit_note_number()
RETURNS TEXT AS $$
DECLARE
  next_num INTEGER;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(credit_note_number FROM 4) AS INTEGER)), 0) + 1
  INTO next_num
  FROM public.credit_notes
  WHERE credit_note_number ~ '^NC-[0-9]+$';

  RETURN 'NC-' || LPAD(next_num::TEXT, GREATEST(4, LENGTH(next_num::TEXT)), '0');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.generate_debit_note_number()
RETURNS TEXT AS $$
DECLARE
  next_num INTEGER;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(debit_note_number FROM 4) AS INTEGER)), 0) + 1
  INTO next_num
  FROM public.debit_notes
  WHERE debit_note_number ~ '^ND-[0-9]+$';

  RETURN 'ND-' || LPAD(next_num::TEXT, GREATEST(4, LENGTH(next_num::TEXT)), '0');
END;
$$ LANGUAGE plpgsql;
