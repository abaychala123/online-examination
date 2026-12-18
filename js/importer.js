export function parseQuestionCSV(file) {
  return new Promise((resolve, reject) => {
    if (!window.Papa) return reject(new Error("CSV parser did not load. Check your internet connection."));
    window.Papa.parse(file, {
      header: true, skipEmptyLines: "greedy",
      complete: result => {
        const required = ["question_text","option_a","option_b","option_c","option_d","correct_option","points","explanation"];
        const headers = result.meta.fields || [];
        const missing = required.filter(h => !headers.includes(h));
        if (missing.length) return reject(new Error("Missing CSV columns: " + missing.join(", ")));
        const rows = result.data.map((r,i) => {
          const correct = String(r.correct_option || "").trim().toUpperCase();
          if (!["A","B","C","D"].includes(correct)) throw new Error(`Row ${i+2}: correct_option must be A, B, C or D.`);
          if (!String(r.question_text || "").trim()) throw new Error(`Row ${i+2}: question_text is required.`);
          return {question_text:r.question_text.trim(),option_a:r.option_a,option_b:r.option_b,option_c:r.option_c,option_d:r.option_d,correct_option:correct,points:Number(r.points || 1),explanation:String(r.explanation || "").trim()};
        });
        resolve(rows);
      },
      error: err => reject(err)
    });
  });
}

// PDF import is text-extraction based. It expects each question to be prepared as CSV
// for reliable answer keys/options. Arbitrary PDF layouts cannot be safely auto-parsed.
export async function extractPDFText(file) {
  const pdfjs = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.worker.min.mjs";
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({data:buffer}).promise;
  let text = "";
  for (let p=1;p<=pdf.numPages;p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    text += content.items.map(x=>x.str).join(" ") + "\n";
  }
  return text;
}