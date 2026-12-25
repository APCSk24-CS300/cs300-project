import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
export const scoreMessages = {
  en: en.trainingScores,
  vi: vi.trainingScores,
};

export const policyScoreMessages = {
  en: { ...en.trainingScorePolicy, categoryNames: Object.values(en.trainingScorePolicy.categoryNames) },
  vi: { ...vi.trainingScorePolicy, categoryNames: Object.values(vi.trainingScorePolicy.categoryNames) },
};

// Presentation-only copy. Handbook labels still come from the bound policy.
export const scoreTableMessages = {
  en: {
    academicYear: "Academic year", semesterOne: "Semester 1", semesterTwo: "Semester 2",
    content: "Description", points: "Points", historicalPolicy: "No training-score policy is available for this semester.",
    noCurrent: "The current semester could not be determined. Please choose a semester.",
    appeal: "Appeal", appealActivity: "Activity score appeal", appealNonActivity: "Other score appeal",
    appealUnavailable: "No eligible appeal options could be established for this semester.",
    appealCheck: "Choose an appeal type. Eligibility is verified again in the filing form.",
    appealLoading: "Checking appeal options", appealClosed: "The assessment appeal window is closed.",
    appealUnknown: "Appeal availability could not be verified.", noDetail: "No recorded contributions",
    raw: "Original points", unverifiedTitle: "Activity title unavailable",
  },
  vi: {
    academicYear: "Năm học", semesterOne: "Học kỳ 1", semesterTwo: "Học kỳ 2",
    content: "Nội dung", points: "Điểm", historicalPolicy: "Học kỳ này chưa có chính sách điểm rèn luyện được xác lập.",
    noCurrent: "Chưa xác định được học kỳ hiện tại. Vui lòng chọn học kỳ.",
    appeal: "Khiếu nại", appealActivity: "Khiếu nại điểm hoạt động", appealNonActivity: "Khiếu nại điểm đánh giá khác",
    appealUnavailable: "Chưa xác định được lựa chọn khiếu nại phù hợp cho học kỳ này.",
    appealCheck: "Chọn loại khiếu nại. Điều kiện gửi yêu cầu sẽ được kiểm tra lại tại biểu mẫu.",
    appealLoading: "Đang kiểm tra điều kiện khiếu nại", appealClosed: "Đã đóng thời gian khiếu nại điểm đánh giá.",
    appealUnknown: "Chưa thể xác minh điều kiện khiếu nại.", noDetail: "Chưa có khoản điểm được ghi nhận",
    raw: "Điểm gốc", unverifiedTitle: "Chưa có tên hoạt động",
  },
} as const;

export const aggregateScoreMessages = {
  en: {
    title: "Final-result averages", annual: "Cumulative academic-year average", degree: "Cumulative degree average",
    complete: "Complete final-result coverage", incomplete: "Incomplete final-result coverage",
    unavailable: "Aggregate unavailable", no_assessed_terms: "No assessed terms",
    assessed: "Finalized, assessed semesters",
    gaps: {
      ongoing: "Ongoing semesters", ended_pending: "Ended semesters awaiting final results",
      missing_term: "Terms without a semester mapping", unavailable: "Terms with unavailable coverage or results",
    },
    incompatible: "Final results use incompatible score scales.",
  },
  vi: {
    title: "Điểm trung bình từ kết quả đã chốt", annual: "Điểm trung bình tích lũy năm học", degree: "Điểm trung bình tích lũy toàn khóa",
    complete: "Đã đủ kết quả đã chốt", incomplete: "Dữ liệu kết quả đã chốt chưa đầy đủ",
    unavailable: "Chưa xác định được điểm trung bình", no_assessed_terms: "Không có học kỳ được đánh giá",
    assessed: "Số học kỳ đã chốt và có đánh giá",
    gaps: {
      ongoing: "Học kỳ đang diễn ra", ended_pending: "Học kỳ đã kết thúc đang chờ chốt kết quả",
      missing_term: "Kỳ chưa được liên kết với học kỳ", unavailable: "Kỳ chưa xác định được phạm vi hoặc kết quả đánh giá",
    },
    incompatible: "Các kết quả đã chốt sử dụng thang điểm không tương thích.",
  },
} as const;
