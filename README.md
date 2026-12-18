# REJI Senior Secondary School

## 1. Configure Supabase
1. Create/open your NEW Supabase project.
2. In Supabase Dashboard → SQL Editor, run all of `supabase/schema.sql`.
3. In `js/config.js`, replace `SUPABASE_URL` and `SUPABASE_ANON_KEY` with the project's Project URL and publishable key (or legacy anon key). Do not use a secret/service_role key in frontend code.
4. In Supabase Authentication → URL Configuration, set your local/deployed Site URL and add redirect URLs.

## 2. Create the first administrator
1. Run the website locally and register your own account using Student registration.
2. Confirm your email if email confirmation is enabled.
3. In Supabase SQL Editor run:
   `update public.profiles set role='admin' where email='YOUR-ADMIN-EMAIL';`
4. Sign out and sign in again. Public registration always creates a student; only a trusted administrator can promote accounts.

## 3. Run locally
Use VS Code Live Server (do not open the HTML with `file://`). Or:
```powershell
npx serve .
```

## 4. Examination workflow
1. Admin/Director/Teacher creates a draft examination with grade, stream, opening and closing times and pass mark.
2. Import questions using the CSV template columns:
   `question_text,option_a,option_b,option_c,option_d,correct_option,points,explanation`
3. An administrator publishes the exam by updating status in Supabase:
   `update public.exams set status='published' where id='EXAM-UUID';`
4. A student in the matching grade/stream can start only within the scheduled window.
5. Database RPC marks the exam on the server. A certificate row is generated only if score >= pass_mark.

## 5. CSV template
Create a CSV with these exact headers:
```csv
question_text,option_a,option_b,option_c,option_d,correct_option,points,explanation
"What is 2 + 2?","3","4","5","6","B",1,"Add two and two."
```
At least 300 questions per subject are supported; the schema has no 20-question cap. Batch import is limited to 1,000 rows at a time in this starter app.

## 6. Important limitations / production checklist
- This is a functional starter MVP, not a fully audited school ERP. Test with test accounts before real student data.
- PDF extraction only extracts selectable text for review. It does not reliably infer MCQ boundaries, answer keys, or explanations from arbitrary PDF layouts. Convert/verify PDF questions into the documented CSV format before import. Scanned PDFs need OCR and human verification.
- Staff role assignment, teacher-to-course assignment, and exam publishing should be moved to a protected admin interface/Edge Function before production. The SQL policies intentionally prevent self-assignment of privileged roles.
- Add a dedicated admin-only publishing workflow, teacher-course restrictions, class enrollment UI, audit logs, backups, rate limits and stronger exam anti-abuse controls before public launch.
- Certificate PDF is a printable browser document; it is not a cryptographic signature. Verify certificate numbers against the database.
- Set a proper privacy policy, terms, school contact details and retention rules before collecting student data.
- Use HTTPS hosting. GitHub Pages can host the static frontend; Supabase remains the backend.
