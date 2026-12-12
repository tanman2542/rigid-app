-- Correction reasons get the same kind of limit as every other free-text field.
update public.shifts set edit_reason = left(edit_reason, 500) where length(edit_reason) > 500;
alter table public.shifts add constraint shifts_edit_reason_len check (edit_reason is null or length(edit_reason) <= 500);
