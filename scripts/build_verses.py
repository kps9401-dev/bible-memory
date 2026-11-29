"""암송 구절 데이터(packages/core/data/verses.json)를 만드는 스크립트.

본문 출처: 개역한글판 성경(1961, 대한성서공회, 저작권 보호기간 만료)
데이터셋: https://github.com/bluesaurel/Korean-Bible-1961-KRV (bible_1961_krv.json)

사용법:
  python3 -I scripts/build_verses.py <bible_1961_krv.json 경로>
"""
import json
import os
import sys

# 영문 책 이름 -> (한글 이름, 약어)
BOOKS = {
    "Genesis": ("창세기", "창"),
    "Joshua": ("여호수아", "수"),
    "Psalms": ("시편", "시"),
    "Proverbs": ("잠언", "잠"),
    "Isaiah": ("이사야", "사"),
    "Jeremiah": ("예레미야", "렘"),
    "Lamentations": ("예레미야애가", "애"),
    "Micah": ("미가", "미"),
    "Habakkuk": ("하박국", "합"),
    "Matthew": ("마태복음", "마"),
    "Mark": ("마가복음", "막"),
    "John": ("요한복음", "요"),
    "Acts": ("사도행전", "행"),
    "Romans": ("로마서", "롬"),
    "1Corinthians": ("고린도전서", "고전"),
    "2Corinthians": ("고린도후서", "고후"),
    "Galatians": ("갈라디아서", "갈"),
    "Ephesians": ("에베소서", "엡"),
    "Philippians": ("빌립보서", "빌"),
    "Colossians": ("골로새서", "골"),
    "1Thessalonians": ("데살로니가전서", "살전"),
    "2Timothy": ("디모데후서", "딤후"),
    "Hebrews": ("히브리서", "히"),
    "James": ("야고보서", "약"),
    "1Peter": ("베드로전서", "벧전"),
    "1John": ("요한일서", "요일"),
    "Revelation": ("요한계시록", "계"),
}

# 단계(tier)별 구절. tier N 구절은 Level N 이상에서 암송 인증할 수 있다.
# (책, 장, 절, 주제)
TIERS = {
    1: [
        ("Genesis", 1, 1, "창조"), ("Psalms", 23, 1, "위로"), ("Philippians", 4, 13, "믿음"),
        ("1Thessalonians", 5, 16, "감사"), ("1Thessalonians", 5, 17, "기도"), ("1Thessalonians", 5, 18, "감사"),
        ("John", 14, 6, "구원"), ("Romans", 3, 23, "구원"), ("Romans", 6, 23, "구원"), ("John", 3, 16, "구원"),
    ],
    2: [
        ("John", 1, 12, "구원"), ("Ephesians", 2, 8, "구원"), ("Ephesians", 2, 9, "구원"), ("Romans", 5, 8, "사랑"),
        ("1John", 1, 9, "용서"), ("2Corinthians", 5, 17, "새 생명"), ("Galatians", 2, 20, "새 생명"),
        ("Romans", 10, 9, "구원"), ("Romans", 10, 10, "구원"), ("Revelation", 3, 20, "구원"),
        ("John", 5, 24, "구원"), ("1John", 5, 11, "확신"), ("1John", 5, 12, "확신"), ("Isaiah", 53, 6, "구원"),
        ("Hebrews", 9, 27, "구원"),
    ],
    3: [
        ("Proverbs", 3, 5, "믿음"), ("Proverbs", 3, 6, "믿음"), ("Joshua", 1, 8, "말씀"), ("Joshua", 1, 9, "용기"),
        ("Psalms", 119, 105, "말씀"), ("Psalms", 119, 11, "말씀"), ("Matthew", 6, 33, "순종"), ("Matthew", 11, 28, "위로"),
        ("Isaiah", 40, 31, "소망"), ("Isaiah", 41, 10, "위로"), ("Jeremiah", 33, 3, "기도"), ("Philippians", 4, 6, "기도"),
        ("Philippians", 4, 7, "평안"), ("1Peter", 5, 7, "위로"), ("1Corinthians", 10, 13, "승리"), ("John", 16, 24, "기도"),
        ("Matthew", 7, 7, "기도"), ("Hebrews", 4, 16, "기도"), ("Romans", 8, 28, "믿음"), ("Romans", 12, 1, "헌신"),
    ],
    4: [
        ("Romans", 12, 2, "헌신"), ("2Timothy", 3, 16, "말씀"), ("2Timothy", 3, 17, "말씀"), ("Hebrews", 4, 12, "말씀"),
        ("Matthew", 4, 4, "말씀"), ("John", 15, 5, "교제"), ("John", 15, 7, "기도"), ("John", 13, 34, "사랑"),
        ("John", 13, 35, "사랑"), ("1Corinthians", 13, 4, "사랑"), ("1Corinthians", 13, 13, "사랑"),
        ("Galatians", 5, 22, "성령"), ("Galatians", 5, 23, "성령"), ("Micah", 6, 8, "순종"), ("Matthew", 22, 37, "사랑"),
        ("Matthew", 22, 39, "사랑"), ("Matthew", 28, 19, "전도"), ("Matthew", 28, 20, "전도"), ("Acts", 1, 8, "전도"),
        ("Romans", 1, 16, "전도"), ("Mark", 10, 45, "섬김"), ("1John", 4, 10, "사랑"), ("1John", 4, 19, "사랑"),
        ("Philippians", 2, 3, "겸손"), ("Philippians", 2, 5, "겸손"),
    ],
    5: [
        ("Psalms", 1, 1, "말씀"), ("Psalms", 1, 2, "말씀"), ("Psalms", 23, 4, "위로"), ("Psalms", 46, 1, "위로"),
        ("Psalms", 37, 5, "믿음"), ("Psalms", 51, 10, "회개"), ("Psalms", 103, 2, "감사"), ("Isaiah", 53, 5, "구원"),
        ("Isaiah", 26, 3, "평안"), ("Jeremiah", 29, 11, "소망"), ("Lamentations", 3, 22, "은혜"),
        ("Lamentations", 3, 23, "은혜"), ("Habakkuk", 3, 18, "감사"), ("Matthew", 5, 16, "전도"),
        ("Matthew", 16, 24, "헌신"), ("Matthew", 6, 34, "평안"), ("Romans", 8, 1, "확신"), ("Romans", 8, 32, "확신"),
        ("Romans", 8, 38, "확신"), ("Romans", 8, 39, "확신"), ("1Corinthians", 15, 58, "헌신"),
        ("2Corinthians", 12, 9, "은혜"), ("Galatians", 6, 9, "소망"), ("Ephesians", 6, 10, "승리"),
        ("Philippians", 3, 13, "소망"), ("Philippians", 3, 14, "소망"), ("Colossians", 3, 23, "헌신"),
        ("Hebrews", 11, 1, "믿음"), ("Hebrews", 11, 6, "믿음"), ("Hebrews", 12, 2, "믿음"),
    ],
}


def main() -> None:
    src = sys.argv[1]
    with open(src, encoding="utf-8") as f:
        bible = {b["book"]: b for b in json.load(f)}

    out = []
    seen = set()
    for tier, refs in TIERS.items():
        for book, ch, vs, topic in refs:
            key = (book, ch, vs)
            if key in seen:
                raise SystemExit(f"중복 구절: {key}")
            seen.add(key)
            chapter = next(c for c in bible[book]["chapters"] if c["chapter"] == ch)
            verse = next(v for v in chapter["verses"] if v["verse"] == vs)
            name, abbr = BOOKS[book]
            out.append({
                "id": f"{abbr}{ch}:{vs}",
                "tier": tier,
                "topic": topic,
                "book": name,
                "chapter": ch,
                "verse": vs,
                "ref": f"{name} {ch}:{vs}",
                "text": verse["text"].strip(),
            })

    dest = os.path.join(os.path.dirname(__file__), "..", "packages", "core", "data", "verses.json")
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    counts = {t: sum(1 for v in out if v["tier"] == t) for t in TIERS}
    print(f"{len(out)}개 구절 저장 -> {os.path.normpath(dest)}  단계별: {counts}")


if __name__ == "__main__":
    main()
