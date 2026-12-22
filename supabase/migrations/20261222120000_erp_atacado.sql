-- ERP Atacado 2.0: clientes, vendas (PDV), orçamentos, caixa e movimentação de estoque.
-- Todas as tabelas ficam com RLS ligado e SEM policies: só são acessadas pelas
-- funções SECURITY DEFINER abaixo (que validam a sessão admin) / service_role.

CREATE SEQUENCE IF NOT EXISTS public.erp_sale_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.erp_quote_number_seq START 1;

CREATE TABLE IF NOT EXISTS public.erp_clients (
  id text PRIMARY KEY,
  name text NOT NULL,
  document text,
  phone text,
  email text,
  address text,
  notes text,
  credit_limit numeric NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Preços privados por produto (custo e atacado). A tabela products é de leitura
-- pública na loja, então custo/atacado NUNCA ficam nela.
CREATE TABLE IF NOT EXISTS public.erp_product_prices (
  product_id text PRIMARY KEY,
  cost_price numeric NOT NULL DEFAULT 0,
  wholesale_price numeric,
  wholesale_min_qty integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.erp_cash_sessions (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'aberto',          -- aberto | fechado
  opening_amount numeric NOT NULL DEFAULT 0,
  closing_counted numeric,
  closing_expected numeric,
  opened_by text,
  notes text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.erp_sales (
  id text PRIMARY KEY,
  number integer NOT NULL DEFAULT nextval('public.erp_sale_number_seq'),
  client_id text,
  client_name text NOT NULL DEFAULT 'Consumidor final',
  client_document text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric NOT NULL DEFAULT 0,
  discount numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  cost_total numeric NOT NULL DEFAULT 0,
  payment_method text NOT NULL DEFAULT 'dinheiro', -- dinheiro | pix | cartao_debito | cartao_credito | boleto | a_prazo
  payment_status text NOT NULL DEFAULT 'pago',     -- pago | a_receber
  amount_received numeric,
  change_amount numeric NOT NULL DEFAULT 0,
  due_date date,
  paid_at timestamptz,
  status text NOT NULL DEFAULT 'concluida',        -- concluida | cancelada
  quote_id text,
  cash_session_id text,
  seller text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS erp_sales_created_idx ON public.erp_sales (created_at DESC);
CREATE INDEX IF NOT EXISTS erp_sales_client_idx ON public.erp_sales (client_id);

CREATE TABLE IF NOT EXISTS public.erp_quotes (
  id text PRIMARY KEY,
  number integer NOT NULL DEFAULT nextval('public.erp_quote_number_seq'),
  client_id text,
  client_name text NOT NULL DEFAULT '',
  client_document text,
  client_phone text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric NOT NULL DEFAULT 0,
  discount numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  valid_until date,
  status text NOT NULL DEFAULT 'aberto',           -- aberto | convertido | recusado
  sale_id text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.erp_cash_entries (
  id text PRIMARY KEY,
  session_id text,
  kind text NOT NULL,                              -- venda | recebimento | suprimento | sangria | estorno
  method text,
  amount numeric NOT NULL DEFAULT 0,               -- positivo entra, negativo sai
  description text,
  sale_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS erp_cash_entries_created_idx ON public.erp_cash_entries (created_at DESC);

CREATE TABLE IF NOT EXISTS public.erp_stock_moves (
  id text PRIMARY KEY,
  product_id text NOT NULL,
  product_name text,
  delta integer NOT NULL,
  stock_after integer,
  kind text NOT NULL,                              -- venda | cancelamento | entrada | ajuste | perda
  reason text,
  ref_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS erp_stock_moves_created_idx ON public.erp_stock_moves (created_at DESC);

ALTER TABLE public.erp_product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_cash_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_stock_moves ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Allowlists do CRUD genérico do admin ampliadas com as tabelas do ERP.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_db_write(
  _token text,
  _op text,
  _table text,
  _row jsonb DEFAULT NULL,
  _on_conflict text DEFAULT NULL,
  _match jsonb DEFAULT NULL,
  _patch jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _email text;
  _expires timestamptz;
  _allowed text[] := ARRAY[
    'customers','products','categories','coupons',
    'affiliates','affiliate_sales','affiliate_consignments',
    'transactions','reviews','store_settings','faq_items',
    'orders','activity_logs','product_waitlist',
    'erp_clients','erp_quotes','erp_cash_sessions','erp_cash_entries','erp_product_prices'
  ];
  _sql text;
  _cols text;
  _vals text;
  _update_set text;
  _where text;
BEGIN
  SELECT email, expires_at INTO _email, _expires
  FROM public.admin_sessions
  WHERE token = _token
  LIMIT 1;

  IF _email IS NULL THEN
    RAISE EXCEPTION 'invalid admin session';
  END IF;
  IF _expires < now() THEN
    RAISE EXCEPTION 'admin session expired';
  END IF;

  IF NOT (_table = ANY(_allowed)) THEN
    RAISE EXCEPTION 'table not allowed: %', _table;
  END IF;

  IF _op = 'upsert' THEN
    IF _row IS NULL THEN RAISE EXCEPTION 'row required'; END IF;

    SELECT string_agg(quote_ident(k), ',') INTO _cols
    FROM jsonb_object_keys(_row) k;
    SELECT string_agg(format('(_pop).%I', k), ',') INTO _vals
    FROM jsonb_object_keys(_row) k;

    IF _on_conflict IS NOT NULL AND _on_conflict <> '' THEN
      SELECT string_agg(format('%I = EXCLUDED.%I', k, k), ', ') INTO _update_set
      FROM jsonb_object_keys(_row) k
      WHERE k <> _on_conflict;

      _sql := format(
        'WITH _pop AS (SELECT * FROM jsonb_populate_record(NULL::public.%I, $1)) '
        || 'INSERT INTO public.%I (%s) SELECT %s FROM _pop '
        || 'ON CONFLICT (%I) DO UPDATE SET %s',
        _table, _table, _cols, _vals, _on_conflict,
        COALESCE(NULLIF(_update_set, ''), format('%I = EXCLUDED.%I', _on_conflict, _on_conflict))
      );
    ELSE
      _sql := format(
        'WITH _pop AS (SELECT * FROM jsonb_populate_record(NULL::public.%I, $1)) '
        || 'INSERT INTO public.%I (%s) SELECT %s FROM _pop',
        _table, _table, _cols, _vals
      );
    END IF;

    EXECUTE _sql USING _row;
    RETURN jsonb_build_object('ok', true);

  ELSIF _op = 'update' THEN
    IF _patch IS NULL OR _match IS NULL THEN
      RAISE EXCEPTION 'patch and match required';
    END IF;

    SELECT string_agg(format('%I = (_pop).%I', k, k), ', ') INTO _update_set
    FROM jsonb_object_keys(_patch) k;
    SELECT string_agg(format('t.%I::text = ($2->>%L)', k, k), ' AND ') INTO _where
    FROM jsonb_object_keys(_match) k;

    _sql := format(
      'WITH _pop AS (SELECT * FROM jsonb_populate_record(NULL::public.%I, $1)) '
      || 'UPDATE public.%I AS t SET %s FROM _pop WHERE %s',
      _table, _table, _update_set, _where
    );
    EXECUTE _sql USING _patch, _match;
    RETURN jsonb_build_object('ok', true);

  ELSIF _op = 'delete' THEN
    IF _match IS NULL THEN RAISE EXCEPTION 'match required'; END IF;

    SELECT string_agg(format('t.%I::text = ($1->>%L)', k, k), ' AND ') INTO _where
    FROM jsonb_object_keys(_match) k;

    _sql := format('DELETE FROM public.%I AS t WHERE %s', _table, _where);
    EXECUTE _sql USING _match;
    RETURN jsonb_build_object('ok', true);

  ELSE
    RAISE EXCEPTION 'unknown op: %', _op;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_db_read(
  _token text,
  _table text,
  _limit int DEFAULT 1000,
  _order_by text DEFAULT NULL,
  _order_dir text DEFAULT 'desc'
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _email text;
  _expires timestamptz;
  _allowed text[] := ARRAY[
    'customers','affiliates','affiliate_sales','affiliate_consignments',
    'transactions','orders','product_waitlist','activity_logs',
    'erp_clients','erp_sales','erp_quotes','erp_cash_sessions',
    'erp_cash_entries','erp_stock_moves','erp_product_prices'
  ];
  _sql text;
  _dir text;
BEGIN
  SELECT email, expires_at INTO _email, _expires
  FROM public.admin_sessions WHERE token = _token LIMIT 1;
  IF _email IS NULL THEN RAISE EXCEPTION 'invalid admin session'; END IF;
  IF _expires < now() THEN RAISE EXCEPTION 'admin session expired'; END IF;
  IF NOT (_table = ANY(_allowed)) THEN RAISE EXCEPTION 'table not allowed: %', _table; END IF;

  _dir := CASE WHEN lower(_order_dir) = 'asc' THEN 'ASC' ELSE 'DESC' END;

  IF _order_by IS NOT NULL AND _order_by <> '' THEN
    _sql := format('SELECT to_jsonb(t) FROM public.%I t ORDER BY %I %s LIMIT %s',
                   _table, _order_by, _dir, _limit);
  ELSE
    _sql := format('SELECT to_jsonb(t) FROM public.%I t LIMIT %s', _table, _limit);
  END IF;

  RETURN QUERY EXECUTE _sql;
END;
$$;

-- ---------------------------------------------------------------------------
-- Helper interno: valida sessão admin e devolve o e-mail.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.erp_assert_admin(_token text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _email text;
  _expires timestamptz;
BEGIN
  SELECT email, expires_at INTO _email, _expires
  FROM public.admin_sessions WHERE token = _token LIMIT 1;
  IF _email IS NULL THEN RAISE EXCEPTION 'invalid admin session'; END IF;
  IF _expires < now() THEN RAISE EXCEPTION 'admin session expired'; END IF;
  RETURN _email;
END;
$$;

-- ---------------------------------------------------------------------------
-- Registrar venda: valida estoque (com lock), baixa estoque, grava venda,
-- movimentação de estoque e lançamento no caixa — tudo na mesma transação.
-- _sale: { id?, clientId?, clientName?, clientDocument?, items:[{productId,name,code,quantity,unitPrice,costPrice}],
--          discount, paymentMethod, paymentStatus, amountReceived?, dueDate?, quoteId?, notes? }
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.erp_register_sale(_token text, _sale jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _email text;
  _id text;
  _number integer;
  _item jsonb;
  _pid text;
  _qty integer;
  _price numeric;
  _cost numeric;
  _stock integer;
  _pname text;
  _subtotal numeric := 0;
  _cost_total numeric := 0;
  _discount numeric;
  _total numeric;
  _method text;
  _pstatus text;
  _received numeric;
  _change numeric := 0;
  _session text;
BEGIN
  _email := public.erp_assert_admin(_token);

  IF _sale IS NULL OR jsonb_typeof(_sale->'items') <> 'array' OR jsonb_array_length(_sale->'items') = 0 THEN
    RAISE EXCEPTION 'A venda precisa de ao menos um item';
  END IF;

  _id := COALESCE(NULLIF(_sale->>'id', ''), 'vd_' || replace(gen_random_uuid()::text, '-', ''));
  IF EXISTS (SELECT 1 FROM public.erp_sales WHERE id = _id) THEN
    RAISE EXCEPTION 'Venda já registrada';
  END IF;

  _method := COALESCE(NULLIF(_sale->>'paymentMethod', ''), 'dinheiro');
  _pstatus := COALESCE(NULLIF(_sale->>'paymentStatus', ''), 'pago');
  IF _pstatus NOT IN ('pago', 'a_receber') THEN RAISE EXCEPTION 'Status de pagamento inválido'; END IF;

  -- 1) baixa de estoque (lock por linha; ordem por id evita deadlock entre vendas simultâneas)
  FOR _item IN
    SELECT value FROM jsonb_array_elements(_sale->'items') ORDER BY value->>'productId'
  LOOP
    _pid := _item->>'productId';
    _qty := COALESCE((_item->>'quantity')::integer, 0);
    _price := COALESCE((_item->>'unitPrice')::numeric, 0);
    _cost := COALESCE((_item->>'costPrice')::numeric, 0);
    IF _qty <= 0 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
    IF _price < 0 THEN RAISE EXCEPTION 'Preço inválido'; END IF;

    SELECT stock, name INTO _stock, _pname FROM public.products WHERE id = _pid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Produto não encontrado: %', _pid; END IF;
    IF _stock < _qty THEN
      RAISE EXCEPTION 'Estoque insuficiente de "%" (disponível: %, pedido: %)', _pname, _stock, _qty;
    END IF;

    UPDATE public.products SET stock = stock - _qty WHERE id = _pid;
    INSERT INTO public.erp_stock_moves (id, product_id, product_name, delta, stock_after, kind, reason, ref_id)
    VALUES ('sm_' || replace(gen_random_uuid()::text, '-', ''), _pid, _pname, -_qty, _stock - _qty, 'venda',
            'Venda ' || _id, _id);

    _subtotal := _subtotal + _price * _qty;
    _cost_total := _cost_total + _cost * _qty;
  END LOOP;

  _discount := LEAST(GREATEST(COALESCE((_sale->>'discount')::numeric, 0), 0), _subtotal);
  _total := _subtotal - _discount;

  _received := NULLIF(_sale->>'amountReceived', '')::numeric;
  IF _pstatus = 'pago' AND _method = 'dinheiro' AND _received IS NOT NULL THEN
    IF _received < _total THEN RAISE EXCEPTION 'Valor recebido menor que o total'; END IF;
    _change := _received - _total;
  END IF;

  SELECT id INTO _session FROM public.erp_cash_sessions WHERE status = 'aberto' ORDER BY opened_at DESC LIMIT 1;

  INSERT INTO public.erp_sales (
    id, client_id, client_name, client_document, items, subtotal, discount, total, cost_total,
    payment_method, payment_status, amount_received, change_amount, due_date, paid_at,
    status, quote_id, cash_session_id, seller, notes
  ) VALUES (
    _id,
    NULLIF(_sale->>'clientId', ''),
    COALESCE(NULLIF(_sale->>'clientName', ''), 'Consumidor final'),
    NULLIF(_sale->>'clientDocument', ''),
    _sale->'items',
    _subtotal, _discount, _total, _cost_total,
    _method, _pstatus, _received, _change,
    NULLIF(_sale->>'dueDate', '')::date,
    CASE WHEN _pstatus = 'pago' THEN now() ELSE NULL END,
    'concluida',
    NULLIF(_sale->>'quoteId', ''),
    _session,
    _email,
    NULLIF(_sale->>'notes', '')
  ) RETURNING number INTO _number;

  IF _pstatus = 'pago' THEN
    INSERT INTO public.erp_cash_entries (id, session_id, kind, method, amount, description, sale_id)
    VALUES ('cx_' || replace(gen_random_uuid()::text, '-', ''), _session, 'venda', _method, _total,
            'Venda #' || _number, _id);
  END IF;

  IF NULLIF(_sale->>'quoteId', '') IS NOT NULL THEN
    UPDATE public.erp_quotes SET status = 'convertido', sale_id = _id, updated_at = now()
    WHERE id = _sale->>'quoteId';
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', _id, 'number', _number, 'total', _total, 'change', _change);
END;
$$;

-- Cancelar venda: devolve estoque e estorna o caixa (se já estava paga).
CREATE OR REPLACE FUNCTION public.erp_cancel_sale(_token text, _id text, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sale public.erp_sales%ROWTYPE;
  _item jsonb;
  _pid text;
  _qty integer;
  _stock integer;
  _pname text;
  _session text;
BEGIN
  PERFORM public.erp_assert_admin(_token);

  SELECT * INTO _sale FROM public.erp_sales WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  IF _sale.status = 'cancelada' THEN RAISE EXCEPTION 'Venda já cancelada'; END IF;

  FOR _item IN SELECT value FROM jsonb_array_elements(_sale.items) ORDER BY value->>'productId'
  LOOP
    _pid := _item->>'productId';
    _qty := COALESCE((_item->>'quantity')::integer, 0);
    SELECT stock, name INTO _stock, _pname FROM public.products WHERE id = _pid FOR UPDATE;
    IF FOUND AND _qty > 0 THEN
      UPDATE public.products SET stock = stock + _qty WHERE id = _pid;
      INSERT INTO public.erp_stock_moves (id, product_id, product_name, delta, stock_after, kind, reason, ref_id)
      VALUES ('sm_' || replace(gen_random_uuid()::text, '-', ''), _pid, _pname, _qty, _stock + _qty,
              'cancelamento', COALESCE(NULLIF(_reason, ''), 'Cancelamento da venda #' || _sale.number), _id);
    END IF;
  END LOOP;

  UPDATE public.erp_sales SET status = 'cancelada', cancelled_at = now(),
    notes = CASE WHEN NULLIF(_reason, '') IS NULL THEN notes
                 ELSE COALESCE(notes || E'\n', '') || 'Cancelada: ' || _reason END
  WHERE id = _id;

  IF _sale.payment_status = 'pago' THEN
    SELECT id INTO _session FROM public.erp_cash_sessions WHERE status = 'aberto' ORDER BY opened_at DESC LIMIT 1;
    INSERT INTO public.erp_cash_entries (id, session_id, kind, method, amount, description, sale_id)
    VALUES ('cx_' || replace(gen_random_uuid()::text, '-', ''), _session, 'estorno', _sale.payment_method,
            -_sale.total, 'Estorno da venda #' || _sale.number, _id);
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Receber uma venda "a receber" (a prazo/boleto).
CREATE OR REPLACE FUNCTION public.erp_settle_sale(_token text, _id text, _method text DEFAULT 'dinheiro')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sale public.erp_sales%ROWTYPE;
  _session text;
BEGIN
  PERFORM public.erp_assert_admin(_token);
  SELECT * INTO _sale FROM public.erp_sales WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  IF _sale.status = 'cancelada' THEN RAISE EXCEPTION 'Venda cancelada'; END IF;
  IF _sale.payment_status = 'pago' THEN RAISE EXCEPTION 'Venda já está paga'; END IF;

  SELECT id INTO _session FROM public.erp_cash_sessions WHERE status = 'aberto' ORDER BY opened_at DESC LIMIT 1;

  UPDATE public.erp_sales SET payment_status = 'pago', paid_at = now(),
    payment_method = CASE WHEN _sale.payment_method IN ('a_prazo','boleto') THEN _sale.payment_method ELSE COALESCE(NULLIF(_method,''), _sale.payment_method) END
  WHERE id = _id;

  INSERT INTO public.erp_cash_entries (id, session_id, kind, method, amount, description, sale_id)
  VALUES ('cx_' || replace(gen_random_uuid()::text, '-', ''), _session, 'recebimento',
          COALESCE(NULLIF(_method,''), _sale.payment_method), _sale.total,
          'Recebimento da venda #' || _sale.number, _id);

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Ajuste manual de estoque (entrada de mercadoria, perda, contagem).
CREATE OR REPLACE FUNCTION public.erp_adjust_stock(
  _token text, _product_id text, _delta integer, _kind text DEFAULT 'ajuste', _reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _stock integer;
  _pname text;
BEGIN
  PERFORM public.erp_assert_admin(_token);
  IF _kind NOT IN ('entrada', 'ajuste', 'perda') THEN RAISE EXCEPTION 'Tipo inválido'; END IF;
  IF _delta = 0 THEN RAISE EXCEPTION 'Informe uma quantidade diferente de zero'; END IF;

  SELECT stock, name INTO _stock, _pname FROM public.products WHERE id = _product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produto não encontrado'; END IF;
  IF _stock + _delta < 0 THEN RAISE EXCEPTION 'O estoque não pode ficar negativo'; END IF;

  UPDATE public.products SET stock = stock + _delta WHERE id = _product_id;
  INSERT INTO public.erp_stock_moves (id, product_id, product_name, delta, stock_after, kind, reason)
  VALUES ('sm_' || replace(gen_random_uuid()::text, '-', ''), _product_id, _pname, _delta, _stock + _delta,
          _kind, NULLIF(_reason, ''));

  RETURN jsonb_build_object('ok', true, 'stock', _stock + _delta);
END;
$$;

-- Funções só podem ser chamadas pelo backend (service_role).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('admin_db_write','admin_db_read','erp_assert_admin','erp_register_sale',
                        'erp_cancel_sale','erp_settle_sale','erp_adjust_stock')
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || r.sig || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || r.sig || ' TO service_role';
  END LOOP;
END $$;
