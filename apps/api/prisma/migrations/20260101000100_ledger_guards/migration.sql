-- Rules the application must never be able to break, whatever its bugs.

-- 1. A journal line is a debit or a credit, never both, never negative.
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_one_side"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" > 0) <> ("credit" > 0)));

-- 2. Posted entries are immutable.
CREATE FUNCTION guard_posted_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'POSTED' THEN
    RAISE EXCEPTION 'Posted journal entry % cannot be changed or deleted', OLD."number" USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER journal_entry_immutable BEFORE UPDATE OR DELETE ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION guard_posted_entry();

-- Lines are written while the entry is a draft; the entry is posted afterwards.
CREATE FUNCTION guard_posted_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE entry uuid;
BEGIN
  FOREACH entry IN ARRAY CASE TG_OP
    WHEN 'INSERT' THEN ARRAY[NEW."entryId"]
    WHEN 'DELETE' THEN ARRAY[OLD."entryId"]
    ELSE ARRAY[OLD."entryId", NEW."entryId"] END
  LOOP
    IF EXISTS (SELECT 1 FROM "JournalEntry" WHERE "id" = entry AND "status" = 'POSTED') THEN
      RAISE EXCEPTION 'Lines of a posted journal entry cannot be changed' USING ERRCODE = 'restrict_violation';
    END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER journal_line_immutable BEFORE INSERT OR UPDATE OR DELETE ON "JournalLine"
  FOR EACH ROW EXECUTE FUNCTION guard_posted_line();

-- 3. An entry can only be posted when it balances, has two or more lines,
--    names its poster and falls in an open period that contains its date.
CREATE FUNCTION guard_posting() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d numeric; c numeric; n int; p "AccountingPeriod"%ROWTYPE;
BEGIN
  IF NEW."status" <> 'POSTED' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Journal entries must be created as drafts and then posted' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(SUM("debit"),0), COALESCE(SUM("credit"),0), COUNT(*) INTO d, c, n
    FROM "JournalLine" WHERE "entryId" = NEW."id";
  IF n < 2 OR d <> c OR d = 0 THEN
    RAISE EXCEPTION 'Journal entry % does not balance (debit %, credit %)', NEW."number", d, c USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."postedById" IS NULL OR NEW."postedAt" IS NULL THEN
    RAISE EXCEPTION 'A posted entry must record who posted it and when' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO p FROM "AccountingPeriod" WHERE "id" = NEW."periodId" FOR SHARE;
  IF p."status" <> 'OPEN' OR NEW."date" < p."startDate" OR NEW."date" > p."endDate" THEN
    RAISE EXCEPTION 'Accounting period % is closed or does not contain the entry date', p."name" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_entry_posting BEFORE INSERT OR UPDATE ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION guard_posting();

-- 4. Logs are append-only.
CREATE FUNCTION guard_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER activity_append_only BEFORE UPDATE OR DELETE ON "ActivityLog" FOR EACH ROW EXECUTE FUNCTION guard_append_only();
CREATE TRIGGER login_append_only BEFORE UPDATE OR DELETE ON "LoginEvent" FOR EACH ROW EXECUTE FUNCTION guard_append_only();
CREATE TRIGGER access_append_only BEFORE UPDATE OR DELETE ON "DocumentAccessLog" FOR EACH ROW EXECUTE FUNCTION guard_append_only();
CREATE TRIGGER version_append_only BEFORE UPDATE OR DELETE ON "DocumentVersion" FOR EACH ROW EXECUTE FUNCTION guard_append_only();

-- 5. Amounts that can never be negative or exceed their document.
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_amounts" CHECK ("total" >= 0 AND "amountPaid" >= 0 AND "amountCredited" >= 0
  AND "balance" = "total" - "amountPaid" - "amountCredited" AND "balance" >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amounts" CHECK ("amount" >= 0 AND "whtAmount" >= 0 AND "amount" + "whtAmount" > 0);
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_amounts" CHECK ("total" >= 0 AND "amountPaid" >= 0 AND "amountPaid" <= "total");
ALTER TABLE "BillPayment" ADD CONSTRAINT "BillPayment_amounts" CHECK ("amount" >= 0 AND "whtAmount" >= 0 AND "amount" + "whtAmount" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount" CHECK ("amount" > 0);
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_hours" CHECK ("hours" > 0 AND "hours" <= 24);
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_rating" CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_dates" CHECK ("endDate" >= "startDate");
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_dates" CHECK ("endDate" >= "startDate");
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_dates" CHECK ("endDate" >= "startDate" AND "days" > 0);
