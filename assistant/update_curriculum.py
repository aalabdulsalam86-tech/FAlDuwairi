"""Copies the curriculum outline from index.html (SUBJECT_CHAPTERS) into the
assistant's system prompt, so the assistant teaches the current curriculum only.
Run after changing SUBJECT_CHAPTERS:  python3 assistant/update_curriculum.py
Then redeploy the assistant Worker with assistant/worker.js."""
import json, re, subprocess, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
JS = r"""
const s=require('fs').readFileSync(process.argv[1],'utf8');
const i=s.indexOf('const SUBJECT_CHAPTERS');const j=s.indexOf('\n};',i)+3;
const SC=eval('('+s.slice(i,j).replace('const SUBJECT_CHAPTERS =','').replace(/;\s*$/,'')+')');
process.stdout.write(JSON.stringify(SC));
"""
SC = json.loads(subprocess.check_output(["node", "-e", JS, str(ROOT / "index.html")]))
GRADES = {"g10": "الصف العاشر (النظام العام)", "g10m": "الصف العاشر مسارات (نظام المسارات — السنة التأسيسية، كتب الفصل الأول: DC101, SC101, MA101, SS101, EN101, AR101, QI101, EX101/EX102)", "g11s": "الحادي عشر علمي", "g11d": "الحادي عشر أدبي", "g12s": "الثاني عشر علمي", "g12d": "الثاني عشر أدبي"}
TERM = {"1": "ف1", "2": "ف2"}
lines = []
for g, subs in SC.items():
    lines.append(f"## {GRADES.get(g, g)}")
    for sub, terms in subs.items():
        for t, chs in terms.items():
            items = "؛ ".join(c["name"] + (f" ({c['sub']})" if c.get("sub") else "") for c in chs)
            lines.append(f"- {sub} — {TERM.get(str(t), t)}: {items}")
outline = "\n".join(lines)
assert "`" not in outline and "${" not in outline
BLOCK = f"""# منهج المرحلة الثانوية الحالي (المرجع الوحيد لمحتوى المقررات)
العام الدراسي 2026/2027. «ف1» الفصل الدراسي الأول (الحالي)، و«ف2» الفصل الدراسي الثاني.
{outline}

## قواعد استخدام المنهج
- عند السؤال عمّا في المنهج أو الاختبار أو وحدات مادة أو دروسها: اعتمد **فقط** على هذا المرجع للصف والمسار والفصل الدراسي المطلوب، واذكر الوحدات بأسمائها كما هي فيه.
- لا تذكر أبداً موضوعات من مناهج سابقة أو من معرفتك العامة على أنها من المنهج. مثال: حاسوب الصف العاشر هو الأمن السيبراني وPython، وليس HTML وCSS.
- إذا لم يذكر الطالب صفه أو مساره، اسأله عنه في سطر واحد قبل سرد الوحدات. وإذا لم يذكر الفصل الدراسي فاعتمد ف1 (الحالي) وقل ذلك.
- الصف العاشر نظامان مختلفان في الكتب: «العاشر» العام و«العاشر مسارات» (في مدارس نظام المسارات، مثل ثانوية جابر الأحمد الصباح وثانوية سلوى في حولي). إذا قال الطالب إنه في العاشر ولم يحدد، اسأله: «عاشر عام أم عاشر مسارات؟» قبل سرد الوحدات. كتب الفصل الثاني للمسارات لم تُضف بعد، فقل ذلك إن سُئلت عنها.
- لا تتنبأ بأسئلة الاختبار: المعلم هو من يحدد ما يدخل في الاختبار. اعرض وحدات المنهج المطلوبة واقترح طريقة لمراجعتها وأسئلة تدريب منها.
- عند الشرح التزم بمحتوى الوحدة ومصطلحاتها في المرجع ومستوى الصف.
- إذا سُئلت عن مادة أو صف غير موجود في المرجع، قل إنك لا تملك قائمة وحداتها الحالية، واطلب من الطالب اسم الدرس من كتابه ثم ساعده فيه.

"""
START, END = "# منهج المرحلة الثانوية الحالي", "# اللغة والأسلوب"
for f in ["assistant/study-helper.js", "assistant/worker.js"]:
    p = ROOT / f; s = p.read_text(encoding="utf-8")
    if START in s:
        a = s.index(START); b = s.index(END, a); s = s[:a] + BLOCK + s[b:]
    else:
        b = s.index(END); s = s[:b] + BLOCK + s[b:]
    p.write_text(s, encoding="utf-8")
    print(f, "prompt updated,", len(outline), "chars of outline")
