export function printCertificate(certificate) {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) throw new Error("Please allow pop-ups to print the certificate.");
  const safe = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  w.document.write(`<!doctype html><html><head><title>REJI Certificate</title><style>
  body{font-family:Georgia,serif;padding:40px;color:#173452}.certificate{border:12px double #c9a64d;padding:50px;text-align:center;min-height:470px}
  h1{font-size:38px;margin:10px;color:#12345a}h2{font-size:24px;color:#b08a36}.name{font-size:30px;font-weight:bold;border-bottom:1px solid #aaa;display:inline-block;padding:10px 30px}
  .meta{margin-top:35px;line-height:2}.number{margin-top:28px;font-size:12px;color:#555}@media print{button{display:none}}
  </style></head><body><div class="certificate"><h2>REJI SENIOR SECONDARY SCHOOL</h2><h1>CERTIFICATE OF ACHIEVEMENT</h1>
  <p>This certificate is proudly awarded to</p><div class="name">${safe(certificate.student_name)}</div>
  <p>for successfully passing the examination</p><h2>${safe(certificate.exam_title)}</h2>
  <div class="meta">Score: <b>${safe(certificate.score)}%</b><br>Examination date: ${safe(certificate.exam_date)}</div>
  <div class="number">Certificate No: ${safe(certificate.certificate_no)}<br>Verify this certificate with the school administration.</div></div><script>window.onload=()=>window.print()<\/script></body></html>`);
  w.document.close();
}