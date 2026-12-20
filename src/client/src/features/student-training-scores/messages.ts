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
