-- ============================================================
-- قائمة معلمي المدرسة + شعب المعلمين من خارج المدرسة
-- نفّذ هذا مرة واحدة في D1 → Console (لا يحذف أي بيانات)
-- ============================================================
-- معلمو ثانوية فهد الدويري (يُرفع من «قائمة معلمي المدرسة» في لوحة المدير)
CREATE TABLE IF NOT EXISTS staff (
  email TEXT PRIMARY KEY,               -- t<الرقم المدني>@moe.edu.kw
  name TEXT NOT NULL,
  department TEXT,
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- شعب يرفعها معلم من خارج المدرسة: owner_id = رقم المعلم. شعب المدرسة: owner_id = NULL
ALTER TABLE classes ADD COLUMN owner_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_classes_owner ON classes(owner_id);
-- ملاحظة: ما دامت قائمة المعلمين فارغة يُعامَل كل المعلمين كمعلمين في المدرسة (كما هو الآن).
