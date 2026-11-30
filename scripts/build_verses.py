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
    "Exodus": ("출애굽기", "출"),
    "Numbers": ("민수기", "민"),
    "Deuteronomy": ("신명기", "신"),
    "1Samuel": ("사무엘상", "삼상"),
    "2Chronicles": ("역대하", "대하"),
    "Nehemiah": ("느헤미야", "느"),
    "Job": ("욥기", "욥"),
    "Ecclesiastes": ("전도서", "전"),
    "Ezekiel": ("에스겔", "겔"),
    "Daniel": ("다니엘", "단"),
    "Hosea": ("호세아", "호"),
    "Joel": ("요엘", "욜"),
    "Nahum": ("나훔", "나"),
    "Zephaniah": ("스바냐", "습"),
    "Zechariah": ("스가랴", "슥"),
    "Malachi": ("말라기", "말"),
    "Luke": ("누가복음", "눅"),
    "1Timothy": ("디모데전서", "딤전"),
    "2Thessalonians": ("데살로니가후서", "살후"),
    "Titus": ("디도서", "딛"),
    "2Peter": ("베드로후서", "벧후"),
    "Jude": ("유다서", "유"),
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


# 6~10단계: "책 장:절 주제" 또는 연속 구절 "책 장:시작절-끝절 주제"
TIERS_TEXT = {
    6: """
John 10:10 생명|John 10:28 확신|John 11:25 부활|John 14:1 평안|John 14:27 평안|John 8:32 진리|John 8:12 빛
John 6:35 생명|John 4:24 예배|John 17:3 영생|John 20:31 믿음|Acts 4:12 구원|Acts 16:31 구원|Acts 2:38 회개
Romans 5:1 화평|Romans 8:18 소망|Romans 8:26 기도|Romans 10:17 믿음|Romans 15:13 소망|1Corinthians 6:19 성결
1Corinthians 6:20 헌신|1Corinthians 2:9 은혜|2Corinthians 4:18 소망|2Corinthians 5:7 믿음|2Corinthians 9:7 나눔
Galatians 5:16 성령|Galatians 6:7 순종|Ephesians 3:20 기도|Ephesians 4:32 용서|Ephesians 5:18 성령
Ephesians 6:11 승리|Philippians 1:6 확신|Philippians 1:21 헌신|Philippians 4:4 기쁨|Philippians 4:19 공급
Colossians 3:2 소망|Colossians 3:16 말씀|1Thessalonians 5:22 성결|1Timothy 4:12 본|2Timothy 1:7 용기
2Timothy 2:15 말씀|Hebrews 10:24 교제|Hebrews 10:25 교제|Hebrews 13:5 만족|Hebrews 13:8 예수|James 1:22 순종
James 4:7 승리|James 5:16 기도|1Peter 3:15 전도|1John 3:18 사랑
""",
    7: """
Genesis 1:27 창조|Genesis 12:2 축복|Genesis 28:15 동행|Genesis 50:20 섭리|Exodus 14:14 승리|Exodus 20:3 계명
Exodus 33:14 동행|Numbers 6:24 축복|Numbers 6:25 축복|Numbers 6:26 축복|Deuteronomy 6:4 신앙고백
Deuteronomy 6:5 사랑|Deuteronomy 31:6 용기|Deuteronomy 31:8 동행|Joshua 24:15 헌신|1Samuel 15:22 순종
1Samuel 16:7 마음|2Chronicles 7:14 회개|Nehemiah 8:10 기쁨|Job 19:25 소망|Job 23:10 연단|Psalms 16:8 동행
Psalms 18:2 피난처|Psalms 19:14 기도|Psalms 27:1 용기|Psalms 27:4 예배|Psalms 32:8 인도|Psalms 34:8 은혜
Psalms 34:18 위로|Psalms 37:4 기쁨|Psalms 40:1 기다림|Psalms 42:5 소망|Psalms 46:10 평안|Psalms 55:22 위로
Psalms 62:5 소망|Psalms 84:10 예배|Psalms 90:12 지혜|Psalms 91:1 피난처|Psalms 91:2 피난처|Psalms 100:4 감사
Psalms 118:24 기쁨|Psalms 121:1 도움|Psalms 121:2 도움|Psalms 127:1 섭리|Psalms 133:1 교제|Psalms 139:14 창조
Psalms 139:23 회개|Psalms 145:18 기도|Psalms 150:6 찬양|Proverbs 1:7 지혜|Proverbs 4:23 마음|Proverbs 9:10 지혜
Proverbs 16:3 맡김|Proverbs 16:9 인도|Proverbs 18:10 피난처|Proverbs 22:6 교육|Proverbs 27:17 교제
Ecclesiastes 3:1 섭리|Ecclesiastes 12:1 경외|Ecclesiastes 12:13 순종
""",
    8: """
Isaiah 1:18 용서|Isaiah 6:8 헌신|Isaiah 9:6 예수|Isaiah 12:2 구원|Isaiah 30:15 평안|Isaiah 40:8 말씀
Isaiah 40:29 능력|Isaiah 43:1 소속|Isaiah 43:2 동행|Isaiah 43:19 새일|Isaiah 55:6 회개|Isaiah 55:8 섭리
Isaiah 55:9 섭리|Isaiah 55:11 말씀|Isaiah 58:11 인도|Isaiah 60:1 빛|Isaiah 61:1 복음|Jeremiah 17:7 믿음
Jeremiah 31:3 사랑|Jeremiah 32:27 능력|Ezekiel 36:26 새마음|Daniel 12:3 전도|Hosea 6:3 지식|Joel 2:28 성령
Micah 7:18 용서|Nahum 1:7 피난처|Habakkuk 2:4 믿음|Zephaniah 3:17 사랑|Zechariah 4:6 성령|Malachi 3:10 헌금
Matthew 5:3 복|Matthew 5:4 복|Matthew 5:5 복|Matthew 5:6 복|Matthew 5:7 복|Matthew 5:8 복|Matthew 5:9 복
Matthew 5:14 빛|Matthew 5:44 사랑|Matthew 6:6 기도|Matthew 6:21 마음|Matthew 6:24 헌신|Matthew 7:12 사랑
Matthew 7:24 순종|Matthew 9:37 전도|Matthew 10:32 고백|Matthew 18:20 교제|Matthew 19:26 능력
Matthew 24:35 말씀|Matthew 26:41 기도|Mark 1:15 회개|Mark 8:36 생명|Mark 9:23 믿음|Mark 11:24 기도
Mark 16:15 전도|Luke 1:37 능력|Luke 2:52 성장|Luke 6:31 사랑|Luke 6:38 나눔|Luke 9:23 헌신
""",
    9: """
Luke 12:15 탐심|Luke 15:7 회개|Luke 19:10 구원|Romans 1:17 믿음|Romans 3:24 은혜|Romans 4:20 믿음
Romans 5:3-4 연단|Romans 6:4 새 생명|Romans 6:11 새 생명|Romans 8:6 성령|Romans 8:14 성령|Romans 8:15 성령
Romans 8:31 확신|Romans 8:37 승리|Romans 10:13 구원|Romans 11:36 찬양|Romans 12:10 사랑|Romans 12:12 소망
Romans 12:18 화평|Romans 12:21 승리|Romans 13:8 사랑|Romans 13:14 성결|Romans 14:8 헌신|Romans 15:4 말씀
1Corinthians 1:18 십자가|1Corinthians 3:16 성전|1Corinthians 9:24 경주|1Corinthians 10:31 영광
1Corinthians 12:27 교회|1Corinthians 13:7 사랑|1Corinthians 15:3-4 복음|1Corinthians 15:57 승리
1Corinthians 16:13 용기|2Corinthians 3:17 자유|2Corinthians 4:7 능력|2Corinthians 4:16 소망
2Corinthians 5:21 구원|2Corinthians 6:2 구원|2Corinthians 7:10 회개|2Corinthians 10:5 승리|Galatians 1:10 헌신
Galatians 3:28 하나됨|Galatians 5:1 자유|Galatians 5:13 섬김|Galatians 6:2 섬김|Galatians 6:14 십자가
Ephesians 1:7 구속|Ephesians 2:10 사명|Ephesians 4:2-3 하나됨|Ephesians 4:26 분노|Ephesians 4:29 언어
Ephesians 5:15-16 지혜|Ephesians 6:1 효도|Philippians 2:13 은혜|Philippians 3:20 소망|Philippians 4:8 생각
Philippians 4:11 만족|Colossians 3:12 성품|Colossians 3:13 용서|Colossians 3:15 평안
""",
    10: """
Colossians 1:13-14 구속|Colossians 2:6-7 성장|Colossians 3:17 감사|Colossians 4:2 기도|Colossians 4:6 언어
1Thessalonians 4:16-17 재림|1Thessalonians 5:11 교제|2Thessalonians 3:3 보호|1Timothy 1:15 구원
1Timothy 2:5 중보|1Timothy 6:6 만족|1Timothy 6:12 승리|2Timothy 2:3 헌신|2Timothy 4:2 전도|2Timothy 4:7 경주
Titus 2:11-12 은혜|Titus 3:5 구원|Hebrews 2:18 도움|Hebrews 4:15 위로|Hebrews 10:23 소망|Hebrews 11:3 창조
Hebrews 12:1 경주|Hebrews 12:11 연단|Hebrews 12:14 성결|Hebrews 13:15 찬양|Hebrews 13:16 나눔
James 1:2-3 연단|James 1:5 지혜|James 1:12 시험|James 1:19 언어|James 2:17 믿음|James 4:8 회개|James 4:10 겸손
James 5:13 기도|1Peter 1:15-16 성결|1Peter 1:18-19 구속|1Peter 2:2 성장|1Peter 2:24 구원|1Peter 4:8 사랑
1Peter 4:10 섬김|1Peter 5:6 겸손|1Peter 5:8 승리|2Peter 1:3 능력|2Peter 3:9 회개|2Peter 3:18 성장
1John 1:7 교제|1John 2:15 성결|1John 2:17 영생|1John 3:1 사랑|1John 4:4 승리|1John 4:7 사랑|1John 4:18 사랑
1John 5:4 승리|1John 5:14 기도|Jude 1:24 보호|Revelation 1:8 하나님|Revelation 2:10 충성|Revelation 3:19 회개
Revelation 21:4 소망|Revelation 22:13 예수|Revelation 22:20 재림|Psalms 23:2-3 위로|1Corinthians 13:5-6 사랑
Matthew 6:9-10 기도|Psalms 103:3-4 은혜|Lamentations 3:24-25 소망|John 1:14 예수
Psalms 119:9 말씀|Matthew 11:29-30 위로|Isaiah 26:4 믿음
""",
}

for _tier, _text in TIERS_TEXT.items():
    _items = []
    for _entry in _text.replace("\n", "|").split("|"):
        _entry = _entry.strip()
        if not _entry:
            continue
        _book, _ref, _topic = _entry.split(" ", 2)
        _ch, _vs = _ref.split(":")
        _items.append((_book, int(_ch), _vs if "-" in _vs else int(_vs), _topic))
    TIERS[_tier] = _items


def main() -> None:
    src = sys.argv[1]
    with open(src, encoding="utf-8") as f:
        bible = {b["book"]: b for b in json.load(f)}

    out = []
    seen = set()
    for tier, refs in TIERS.items():
        for book, ch, vs, topic in refs:
            # 연속 구절: "3-4"
            start, end = (int(x) for x in vs.split("-")) if isinstance(vs, str) else (vs, vs)
            for n in range(start, end + 1):
                key = (book, ch, n)
                if key in seen:
                    raise SystemExit(f"중복 구절: {key}")
                seen.add(key)
            chapter = next(c for c in bible[book]["chapters"] if c["chapter"] == ch)
            texts = []
            for n in range(start, end + 1):
                found = [v for v in chapter["verses"] if v["verse"] == n]
                if not found:
                    raise SystemExit(f"없는 구절: {book} {ch}:{n}")
                texts.append(found[0]["text"].strip())
            name, abbr = BOOKS[book]
            span = f"{start}" if start == end else f"{start}-{end}"
            item = {
                "id": f"{abbr}{ch}:{span}",
                "tier": tier,
                "topic": topic,
                "book": name,
                "chapter": ch,
                "verse": start,
                "ref": f"{name} {ch}:{span}",
                "text": " ".join(texts),
            }
            if end != start:
                item["verseEnd"] = end
            out.append(item)

    dest = os.path.join(os.path.dirname(__file__), "..", "packages", "core", "data", "verses.json")
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    counts = {t: sum(1 for v in out if v["tier"] == t) for t in TIERS}
    print(f"{len(out)}개 구절 저장 -> {os.path.normpath(dest)}  단계별: {counts}")


if __name__ == "__main__":
    main()
