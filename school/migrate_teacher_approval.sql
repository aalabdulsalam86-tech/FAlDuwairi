-- اعتماد الإدارة للمعلمين الجدد + مدرسة المعلم. الخادم يضيف العمودين تلقائياً عند أول طلب؛ هذا الملف للتشغيل اليدوي فقط.
ALTER TABLE teachers ADD COLUMN school TEXT;
ALTER TABLE teachers ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;  -- الحسابات السابقة تبقى معتمدة
