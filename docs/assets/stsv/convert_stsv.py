"""Converts the HCMUS student handbook PDF (Sổ tay sinh viên) into the Markdown file the AI assistant indexes.

Usage: python3 convert_stsv.py STSV2025_ONLINE.pdf ../../../src/server/assets/knowledge/stsv-2025.md
Needs poppler's pdftotext. Run once per handbook edition, then review the diff: the output is committed and is what the
server indexes (src/server/src/ai/knowledge/handbookDocuments.ts).

Output layout:
  # <part title from the table of contents>     one per table-of-contents entry
  ## Chương <n>. <title>                         chapters of a regulation
  ### Điều <n>. <title>                          articles of a regulation
  <!-- page <n> -->                              printed page number, so answers can cite pages
Two-column pages are split at their gutter so the columns read in order.
"""
import re
import subprocess
import sys

PAGE_OFFSET = 2  # PDF page = printed page + 2 (cover and table of contents)

# Printed start page and title of each table-of-contents entry, in order. Start pages were checked against the pages
# themselves: the printed table of contents is off for a few entries.
PARTS = [
    (1, 'Tổng quan về Trường Đại học Khoa học tự nhiên, ĐHQG-HCM'),
    (5, 'Các Phòng chức năng, Bộ phận tham vấn tâm lý, Thư viện'),
    (15, 'Các Khoa'),
    (49, 'Đoàn Thanh niên, Hội Sinh viên'),
    (52, 'Trung tâm Ngoại ngữ, Chuẩn đầu ra Ngoại ngữ'),
    (55, 'Kế hoạch năm học 2025-2026'),
    (59, 'Trích lược Quy chế Đào tạo trình độ Đại học Trường ĐH KHTN'),
    (86, 'Trích lược Quy định Công tác Khảo thí Trường ĐH KHTN'),   # the table of contents says 84
    (98, 'Trích lược Quy chế Công tác Sinh viên'),
    (116, 'Trích lược Quy chế Đánh giá kết quả rèn luyện sinh viên hệ chính quy Trường ĐH KHTN'),
    (126, 'Phụ lục Khung điểm chi tiết của các nội dung đánh giá kết quả rèn luyện sinh viên'),
    (136, 'Trích lược Quy định khen thưởng kỷ luật sinh viên'),
    (147, 'Phụ lục Một số nội dung vi phạm và khung xử lý kỷ luật sinh viên'),
    (156, 'Trích lược Quy chế Ngoại trú, Nội trú'),
    (162, 'Nội quy cơ quan'),
    (166, 'Thông tin miễn giảm học phí, Trợ cấp xã hội, Chính sách sinh viên dân tộc thiểu số'),
    (169, 'Chính sách sinh viên dân tộc thiểu số rất ít người, Chính sách sinh viên khuyết tật'),
    (172, 'Quy định về các chính sách học bổng cho sinh viên'),
    (173, 'Danh mục điện thoại các tổ đảm bảo an ninh trật tự Trường'),
    (175, 'Lưu ý sinh viên về an toàn'),
    (177, 'Các tuyến xe buýt'),
]

# Pages 49-50 (Youth Union, Student Association) are posters whose font has no Unicode map, and OCR reads their stylised
# text badly, so they were transcribed by hand from the page images (2025-2026 edition). Check them for a new edition.
MANUAL_PAGES = {
    49: [
        '### ĐOÀN TNCS HỒ CHÍ MINH TRƯỜNG ĐẠI HỌC KHOA HỌC TỰ NHIÊN, ĐHQG-HCM',
        'Khẩu hiệu: Tự tin - Sáng tạo - Tri thức - Trách nhiệm.',
        'Với vai trò và sứ mệnh dẫn dắt đoàn viên, thanh niên, Đoàn trường đã vinh dự nhận được nhiều khen thưởng các cấp '
        'và tự hào là một trong những đơn vị dẫn đầu trong công tác đoàn và phong trào thanh niên của thành phố. '
        'Đoàn trường được tặng Huân chương Lao động hạng II.',
        'Đoàn trường có 11 cơ sở Đoàn và 03 câu lạc bộ/đội/nhóm.',
        'Hoạt động bồi dưỡng, rèn luyện, chăm lo sinh viên làm công tác Đoàn: Tập huấn cán bộ Đoàn; Cuộc thi "Đi tìm thủ lĩnh"; '
        'Tuần lễ Công dân trẻ; Phấn đấu dưới cờ Đảng (lễ kết nạp đảng viên mới); Đêm hội văn hóa; Hội thi "Tuổi trẻ với các môn '
        'khoa học Mác - Lênin và tư tưởng Hồ Chí Minh"; Tuyên dương "Thanh niên tiên tiến làm theo lời Bác".',
        'Định hướng: giáo dục tuyên truyền pháp luật, tư tưởng chính trị; rèn luyện đạo đức lối sống.',
        'Chương trình Sinh viên nghiên cứu khoa học: chuỗi các hoạt động phát huy niềm đam mê nghiên cứu khoa học, chiếm lĩnh tri '
        'thức và ứng dụng học thuật vào các hoạt động công tác. Điển hình như các cuộc thi học thuật, Chương trình Sinh viên Khoa '
        'học - Công nghệ, Giải thưởng Sinh viên nghiên cứu khoa học Euréka, Diễn đàn Trí thức trẻ Việt Nam toàn cầu,...',
        'Xây dựng tác phong cán bộ Đoàn: Giỏi chuyên môn, Vững nghiệp vụ, Chuẩn tác phong.',
        'Liên hệ Đoàn trường: Cơ sở 1: Phòng F106, 227 Nguyễn Văn Cừ, phường Chợ Quán, TP. HCM. Cơ sở 2: Tầng 2, Nhà điều hành, '
        'Khu phố 6, phường Linh Trung, TP. Thủ Đức. Email: doantn@hcmus.edu.vn',
    ],
    50: [
        '### HỘI SINH VIÊN VIỆT NAM TRƯỜNG ĐẠI HỌC KHOA HỌC TỰ NHIÊN, ĐHQG-HCM',
        'Là một trong những đơn vị dẫn đầu trong công tác hội và phong trào sinh viên TP. Hồ Chí Minh. Tự hào là cái nôi của '
        'phong trào, hoạt động tình nguyện vì cộng đồng và là "ngôi trường của Sinh viên 5 tốt". '
        'Hội Sinh viên trường được tặng Huân chương Lao động hạng III.',
        'Hội Sinh viên trường có 9 cơ sở Hội và 10 câu lạc bộ/đội/nhóm.',
        'Khẩu hiệu: Làm chủ tri thức - Chủ động hội nhập; Hiện thực đam mê - Vững tâm lập nghiệp.',
        'Các mảng hoạt động: Học thuật - Kỹ năng - Hội nhập; Nâng cao thể chất, văn hóa, tinh thần; Ứng dụng học thuật vào '
        'tình nguyện vì cộng đồng; Phong trào "Sinh viên 5 tốt" (học tập tốt, đạo đức tốt, thể lực tốt, kĩ năng tốt, hội nhập tốt).',
        'Liên hệ Đoàn - Hội: Facebook https://www.facebook.com/DoanHoiHCMUS, email hoisinhvien@hcmus.edu.vn',
    ],
}

LIST_START = re.compile(r'^([-+•▪●]\s|[a-zđ]\)\s|\d+(\.\d+)*[.)]\s|[IVX]+\.\s)')
CHAPTER = re.compile(r'^Chương\s+([IVXLC]+|\d+)\s*[.:]?\s*(.*)$')
ARTICLE = re.compile(r'^Điều\s+(\d+)\s*\.\s*(.+)$')


def gutter(lines):
    """Column where a two-column page splits, or None for a single-column page."""
    body = [l for l in lines if l.strip()]
    if len(body) < 8:
        return None
    width = max(len(l) for l in body)
    best, best_n = None, 0
    for c in range(25, width - 15):
        n = 0
        for l in body:
            left, right = l[:c], l[c:]
            if len(l) > c and l[c - 2:c + 1].strip() == '' and left.strip() and right.strip():
                n += 1
            elif len(l) > c + 1 and l[c - 2:c + 1].strip() != '':
                n -= 2   # text crosses the column
        if n > best_n:
            best, best_n = c, n
    return best if best_n >= 0.4 * len(body) else None


def page_lines(layout_page):
    lines = layout_page.split('\n')
    c = gutter(lines)
    if c is None:
        return [l.strip() for l in lines]
    return [l[:c].strip() for l in lines] + [''] + [l[c:].strip() for l in lines]


def reflow(lines):
    """Joins wrapped lines into paragraphs, keeping headings and list items on their own lines."""
    out, para = [], ''

    def flush():
        nonlocal para
        if para:
            out.append(para)
            para = ''

    for s in lines:
        if not s:
            flush()
            continue
        if CHAPTER.match(s) or ARTICLE.match(s) or LIST_START.match(s) or s.isupper():
            flush()
            para = s
            if CHAPTER.match(s) or ARTICLE.match(s) or (s.isupper() and len(s) < 80):
                flush()
            continue
        para = f'{para} {s}' if para else s
    flush()
    return [re.sub(r'\s{3,}', ' | ', p) for p in out]   # table cells stay apart


def caps_headings(paragraphs):
    """Outside the regulations, runs of short all-caps lines (a faculty, an office, a topic) become one ### heading."""
    out, run = [], []
    for p in paragraphs + ['']:
        if p and len(p) < 80 and p.isupper() and ' | ' not in p:
            run.append(p)
            continue
        if run:
            title = ' '.join(run)
            # Each faculty is a chapter of the "Các Khoa" part, so its sub-topics keep the faculty's name.
            out.append(('## ' if title.startswith('KHOA ') and not title.startswith('KHOA HỌC ') else '### ') + title if len(title) > 3 else title)
            run = []
        if p:
            out.append(p)
    return out


def convert(pdf):
    text = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, check=True).stdout.decode('utf-8')
    pages = text.split('\f')
    md = ['<!-- Generated by docs/assets/stsv/convert_stsv.py from the HCMUS Sổ tay sinh viên. Do not edit by hand. -->', '']
    for i, (start, title) in enumerate(PARTS):
        end = PARTS[i + 1][0] - 1 if i + 1 < len(PARTS) else len(pages) - PAGE_OFFSET
        md += [f'# {title}', '']
        pending_chapter = None
        for printed in range(start, end + 1):
            idx = printed + PAGE_OFFSET - 1
            if idx >= len(pages):
                break
            if printed in MANUAL_PAGES:
                md += [f'<!-- page {printed}: transcribed by hand -->', f'<!-- page {printed} -->', '']
                for p in MANUAL_PAGES[printed]:
                    md += [p, '']
                continue
            if pages[idx].count('\x03') > 20:
                md += [f'<!-- page {printed}: text not extractable -->', '']
                continue
            lines = page_lines(pages[idx])
            lines = [l for l in lines if l != str(printed) and l != title]   # page number and running title
            md += [f'<!-- page {printed} -->', '']
            paragraphs = reflow(lines)
            if printed < 59 or printed >= 162:
                paragraphs = caps_headings(paragraphs)
            for p in paragraphs:
                if p.startswith('## ') or p.startswith('### '):
                    md += [p, '']
                    continue
                if pending_chapter is not None:
                    md += [f'## {pending_chapter}. {p}' if p.isupper() else f'## {pending_chapter}', '']
                    if not p.isupper():
                        md += [p, '']
                    pending_chapter = None
                    continue
                m = CHAPTER.match(p)
                if m and len(p) < 120 and printed >= 59 and (not m.group(2).strip() or m.group(2).isupper()):
                    if m.group(2).strip():
                        md += [f'## Chương {m.group(1)}. {m.group(2).strip()}', '']
                    else:
                        pending_chapter = f'Chương {m.group(1)}'
                    continue
                m = ARTICLE.match(p)
                if m and printed >= 59:
                    md += [f'### Điều {m.group(1)}. {m.group(2).strip()}', '']
                    continue
                md += [p, '']
    return '\n'.join(md).rstrip() + '\n'


if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    with open(dst, 'w', encoding='utf-8', newline='\n') as f:
        f.write(convert(src))
