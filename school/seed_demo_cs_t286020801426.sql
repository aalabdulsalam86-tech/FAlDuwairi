-- ============================================================
-- بيانات عرض تجريبية — نظام درجات الحاسوب (من 100)
-- المعلم: t286020801426@moe.edu.kw — الشعب: 10-5، 10-6، 11S-2، 11S-3
-- الأسابيع 1–12: حاضر، أوراق العمل 2/2 والسلوك 2/2 كل أسبوع → 20/20 لكل منهما
-- الأسبوع 13: المشروع 20/20، الاختبار النهائي بين 32 و40 (ثابت لكل طالب)، المجموع = 60 + الاختبار
-- نفّذ بعد migrate_cs_grading.sql. لا يحذف شيئاً؛ يستبدل سجلات هذا المعلم في هذه الشعب فقط.
-- ============================================================
INSERT INTO progress(student_id,teacher_id,week,status,behavior,activities,practical,project,exam,final_result,worksheet,note,updated_at)
WITH RECURSIVE wk(w) AS (SELECT 1 UNION ALL SELECT w + 1 FROM wk WHERE w < 12)
SELECT s.id, t.id, wk.w, 'present', 2, 0, 0, NULL, NULL, NULL, 2, NULL, datetime('now')
FROM students s, wk, teachers t
WHERE t.email = 't286020801426@moe.edu.kw' AND s.active = 1 AND s.class_code IN ('10-5','10-6','11S-2','11S-3')
ON CONFLICT(student_id,teacher_id,week) DO UPDATE SET status=excluded.status, behavior=excluded.behavior, activities=0, practical=0,
  project=NULL, exam=NULL, final_result=NULL, worksheet=excluded.worksheet, note=NULL, updated_at=excluded.updated_at;

INSERT INTO progress(student_id,teacher_id,week,status,behavior,activities,practical,project,exam,final_result,worksheet,note,updated_at)
SELECT s.id, t.id, 13, 'present', 0, 0, 0, 20, 32 + ((s.id * 7919) % 17) * 0.5, 60 + 32 + ((s.id * 7919) % 17) * 0.5, NULL, NULL, datetime('now')
FROM students s, teachers t
WHERE t.email = 't286020801426@moe.edu.kw' AND s.active = 1 AND s.class_code IN ('10-5','10-6','11S-2','11S-3')
ON CONFLICT(student_id,teacher_id,week) DO UPDATE SET status='present', behavior=0, activities=0, practical=0,
  project=excluded.project, exam=excluded.exam, final_result=excluded.final_result, worksheet=NULL, note=NULL, updated_at=excluded.updated_at;

-- تحقق: عدد السجلات لكل شعبة، ومتوسط المجموع، والقسم (يجب أن يحتوي على «حاسوب» ليظهر نظام الـ100)
SELECT s.class_code, COUNT(DISTINCT s.id) AS students, COUNT(*) AS rows, ROUND(AVG(CASE WHEN p.week = 13 THEN p.final_result END), 2) AS avg_total
FROM progress p JOIN students s ON s.id = p.student_id JOIN teachers t ON t.id = p.teacher_id
WHERE t.email = 't286020801426@moe.edu.kw' GROUP BY s.class_code;
SELECT id, name, department FROM teachers WHERE email = 't286020801426@moe.edu.kw';
-- إن لم يكن القسم «قسم الحاسوب»، فعّل السطر التالي:
-- UPDATE teachers SET department = 'قسم الحاسوب' WHERE email = 't286020801426@moe.edu.kw';
