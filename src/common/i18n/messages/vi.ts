/** Vietnamese is the reference: every other language has exactly these keys. */
export const vi = {
  terms: {
    patient: 'bệnh nhân',
    doctor: 'bác sĩ',
    consultation: 'Tư vấn ban đầu',
    generalCheckup: 'Khám tổng quát',
    none: 'không có',
    minutes: '{count} phút',
    bookingStatus: {
      PENDING: 'chờ xác nhận',
      CONFIRMED: 'đã xác nhận',
      QUEUED: 'trong hàng đợi',
      CHECKED_IN: 'đã đến, chờ khám',
      IN_PROGRESS: 'đang khám',
      AWAITING_RESULTS: 'chờ kết quả',
      COMPLETED: 'đã khám xong',
      CANCELLED: 'đã hủy',
      NO_SHOW: 'không đến',
    },
    cancelReasons: {
      BUSY: 'bận việc',
      FEELS_BETTER: 'đã đỡ',
      ELSEWHERE: 'khám nơi khác',
      OTHER: 'lý do khác',
    },
    invoiceType: {
      CONSULTATION: 'Khám bệnh',
      SERVICE: 'Dịch vụ, xét nghiệm',
      PHARMACY: 'Thuốc',
      LAB: 'Xét nghiệm',
    },
    invoiceStatus: {
      DRAFT: 'Nháp',
      OPEN: 'Chờ thanh toán',
      ISSUED: 'Đã phát hành, chờ thanh toán',
      PAID: 'Đã thanh toán',
      CANCELLED: 'Đã hủy',
      REFUNDED: 'Đã hoàn tiền',
    },
  },

  notifications: {
    BOOKING_MOVED_DESK: {
      title: 'Bệnh nhân đổi giờ hẹn',
      content: '{patientName} đổi lịch sang {time}, ngày {date}.',
    },
    RESULT_NEW: {
      title: 'Có kết quả mới',
      content: '{patientName}: có thêm kết quả của lần khám ngày {date}.',
    },
    FAMILY_VERIFIED: {
      title: 'Đã mở hồ sơ người thân',
      content: 'Bạn xem được hồ sơ khám của {patientName} từ bây giờ.',
    },
    FAMILY_REFUSED: {
      title: 'Chưa mở được hồ sơ người thân',
      content: 'Hồ sơ của {patientName} chưa mở được. Lý do: {reason}',
    },
    RESULT_CRITICAL: {
      title: 'Kết quả nguy hiểm',
      content:
        '{patientName}: {serviceName} không thể chờ. Hãy mở kết quả và xác nhận hướng xử trí.',
    },
    RESULT_ESCALATED: {
      title: 'Kết quả nguy hiểm chưa ai nhận',
      content:
        '{patientName}: quá 10 phút chưa có ai xác nhận kết quả {serviceName}.',
    },
    MEDICINE_QUESTION: {
      title: 'Nhà thuốc hỏi bác sĩ',
      content: '{patientName}, {medicineName}: {question}',
    },
    MEDICINE_ANSWERED: {
      title: 'Bác sĩ đã trả lời',
      content: '{patientName}, {medicineName}: {answer}',
    },
    DISCOUNT_REQUESTED: {
      title: 'Có miễn giảm chờ duyệt',
      content: '{staffName} xin giảm {percent}% cho {patientName}.',
    },
    DISCOUNT_APPROVED: {
      title: 'Miễn giảm đã được duyệt',
      content: 'Giảm {percent}% cho {patientName}. Có thể thu tiền.',
    },
    DISCOUNT_REFUSED: {
      title: 'Miễn giảm không được duyệt',
      content: 'Đề nghị giảm {percent}% cho {patientName} không được duyệt.',
    },
    REQUEST_NEW: {
      title: 'Yêu cầu mới từ trang đặt lịch',
      content: '{patientName} muốn làm {count} dịch vụ. Hãy xác nhận giờ hẹn.',
    },
    REQUEST_TO_REVIEW: {
      title: 'Yêu cầu dịch vụ chờ duyệt',
      content: '{patientName} chọn trước {count} dịch vụ.',
    },
    REQUEST_REVIEWED: {
      title: 'Bác sĩ đã xem yêu cầu của bạn',
      content: 'Bạn chỉ trả tiền cho những dịch vụ được duyệt, tại phòng khám.',
    },
    REQUEST_CONFIRMED: {
      title: 'Giờ hẹn đã được xác nhận',
      content:
        'Hẹn gặp bạn ngày {date} lúc {time}. Bác sĩ sẽ xem các dịch vụ bạn chọn.',
    },
    REQUEST_DECLINED: {
      title: 'Chưa thể nhận yêu cầu',
      content: 'Lý do: {reason}',
    },
    LEAVE_REQUESTED: {
      title: 'Đơn xin nghỉ mới',
      content: '{doctorName} xin nghỉ từ {from} đến {to}.',
    },
    LEAVE_APPROVED: {
      title: 'Đơn nghỉ được duyệt',
      content: 'Đơn nghỉ từ {from} đến {to} đã được duyệt.',
    },
    LEAVE_REFUSED: {
      title: 'Đơn nghỉ không được duyệt',
      content: 'Đơn nghỉ từ {from} đến {to} không được duyệt. Lý do: {reason}',
    },
    INCIDENT_SEVERE: {
      title: 'Sự cố nặng',
      content: '{number}, mức {level}. Hãy gọi ngay cho người báo cáo.',
    },
    DISEASE_DUE: {
      title: 'Sắp hết hạn báo trạm y tế',
      content: 'Lượt khám {visitCode}: phải báo trạm y tế trước {time}.',
    },
    MEDICINE_RECALLED: {
      title: 'Thu hồi lô thuốc',
      content: '{medicineName}, lô {lot}. {count} người bệnh đã nhận.',
    },
    RESULTS_READY_DOCTOR: {
      title: 'Đã có kết quả cận lâm sàng',
      content:
        'Bệnh nhân {patientName} đã làm xong các chỉ định. Bạn có thể kết luận.',
    },
    RESULTS_READY_PATIENT: {
      title: 'Đã có kết quả cận lâm sàng',
      content:
        'Tất cả kết quả của bạn đã có. Vui lòng quay lại phòng khám gặp bác sĩ.',
    },
    ORDERS_TO_BILL: {
      title: 'Chỉ định mới cần thu tiền',
      content:
        'Bệnh nhân {patientName} có chỉ định cận lâm sàng mới. Vui lòng thu tiền tại quầy.',
    },
    ORDERS_TO_PAY: {
      title: 'Bác sĩ có chỉ định mới',
      content:
        'Bác sĩ đã chỉ định dịch vụ cận lâm sàng. Vui lòng ra quầy thu ngân để thanh toán.',
    },
    PRESCRIPTION_NEW: {
      title: 'Có đơn thuốc mới',
      content:
        'Bệnh nhân {patientName} đã khám xong và có đơn thuốc. Vui lòng chuẩn bị thuốc.',
    },
    DIRECT_SERVICES_TO_BILL: {
      title: 'Đăng ký dịch vụ trực tiếp',
      content:
        'Bệnh nhân {patientName} đã đăng ký {count} dịch vụ trực tiếp. Vui lòng thu tiền.',
    },
    PATIENT_TURN: {
      title: 'Đã đến lượt khám của bạn',
      content: 'Bác sĩ {doctorName} đang chờ bạn. Vui lòng vào phòng khám.',
    },
    PATIENT_IN_QUEUE_DESK: {
      title: 'Bệnh nhân đã vào hàng đợi',
      content: '{patientName} đã vào hàng đợi, số thứ tự {position}.',
    },
    PATIENT_IN_QUEUE_DOCTOR: {
      title: 'Bệnh nhân mới vào hàng đợi',
      content:
        'Bệnh nhân {patientName}, số thứ tự {position}, đã đến và đang chờ khám.',
    },
    BOOKING_CREATED_DESK: {
      title: 'Lịch hẹn mới',
      content: '{patientName} vừa đặt lịch: {serviceName}.',
    },
    BOOKING_STATUS_DESK: {
      title: 'Lịch hẹn thay đổi',
      content: 'Lịch hẹn của {patientName}: {status}.',
    },
    BOOKING_CANCELLED_DESK: {
      title: 'Lịch hẹn đã hủy',
      content: 'Lịch hẹn của {patientName} đã bị hủy. Lý do: {reason}.',
    },
    PAYMENT_DUE: {
      title: 'Chờ thanh toán dịch vụ',
      content:
        'Bệnh nhân {patientName} đã khám xong bước tư vấn. Cần thu tiền dịch vụ: {serviceName}.',
    },
    BOOKING_PROCESSING: {
      title: 'Đã giữ giờ hẹn',
      content:
        '{patientName}: hẹn {doctorName} ngày {date} lúc {time}. Phòng khám sẽ xác nhận.',
    },
    BOOKING_CONFIRMED: {
      title: 'Lịch hẹn đã được xác nhận',
      content: '{patientName}: hẹn {doctorName} ngày {date} lúc {time}.',
    },
    BOOKING_PROMOTED: {
      title: 'Lịch hẹn đã được xác nhận',
      content:
        'Lịch hẹn {serviceName} của bạn đã chuyển từ danh sách chờ sang xác nhận.',
    },
    BOOKING_CANCELLED: {
      title: 'Lịch hẹn đã bị hủy',
      content: 'Lịch hẹn của {patientName} ngày {date} đã bị hủy.',
    },
    BOOKING_MOVED: {
      title: 'Lịch hẹn đã đổi giờ',
      content:
        'Lịch hẹn của {patientName} chuyển sang ngày {date} lúc {time}, với {doctorName}.',
    },
    BOOKING_REMINDER: {
      title: 'Nhắc lịch khám',
      content: '{patientName}: hẹn {doctorName} ngày {date} lúc {time}.',
    },
    PRESCRIPTION_READY: {
      title: 'Có đơn thuốc mới',
      content: '{patientName}: bác sĩ đã kê đơn trong lần khám ngày {date}.',
    },
    VISIT_FINISHED: {
      title: 'Bác sĩ đã ký hồ sơ',
      content:
        'Xem lời dặn của lần khám ngày {date}, người khám: {patientName}.',
    },
    INVOICE_ISSUED: {
      title: 'Hóa đơn mới',
      content: 'Hóa đơn {invoiceNumber} ({invoiceType}) đã được phát hành.',
    },
    PAYMENT_RECEIVED: {
      title: 'Thanh toán mới',
      content:
        '{patientName} đã thanh toán hóa đơn {invoiceNumber} ({amount}).',
    },
    LAB_WORK_NEW: {
      title: 'Phiếu xét nghiệm mới',
      content:
        'Bệnh nhân {patientName} đã thanh toán. Vui lòng thực hiện các chỉ định xét nghiệm.',
    },
    LAB_PAYMENT_CONFIRMED: {
      title: 'Đã nhận thanh toán xét nghiệm',
      content:
        'Chúng tôi đã nhận thanh toán của bạn. Vui lòng đến khu cận lâm sàng.',
    },
    OFF_DAY_REQUESTED: {
      title: 'Yêu cầu nghỉ phép mới',
      content: 'Bác sĩ {doctorName} xin nghỉ ngày {date}. Lý do: {reason}.',
    },
    OFF_DAY_APPROVED: {
      title: 'Yêu cầu nghỉ phép được duyệt',
      content: 'Yêu cầu nghỉ ngày {date} của bạn đã được duyệt.',
    },
    OFF_DAY_REJECTED: {
      title: 'Yêu cầu nghỉ phép bị từ chối',
      content: 'Yêu cầu nghỉ ngày {date} của bạn đã bị từ chối.',
    },
    EMERGENCY_OPENED_LEAD: {
      title: 'Mở hồ sơ khẩn cấp',
      content:
        '{doctorName} đã mở khẩn cấp hồ sơ của {patientName}. Lý do: {reason}.',
    },
    EMERGENCY_OPENED_PATIENT: {
      title: 'Hồ sơ của bạn được mở khẩn cấp',
      content: 'Bác sĩ {doctorName} đã mở bệnh án của bạn. Lý do: {reason}.',
    },
    PATIENT_REGISTERED: {
      title: 'Bệnh nhân mới đăng ký',
      content: '{patientName} vừa tạo tài khoản bệnh nhân.',
    },
  },

  emails: {
    layout: {
      automatic: 'Email này được gửi tự động từ {brandName}.',
      noReply: 'Vui lòng không trả lời email này.',
      rights: 'Bảo lưu mọi quyền.',
      regards: 'Trân trọng,',
      team: 'Đội ngũ {brandName}',
      greeting: 'Chào {name},',
    },
    fields: {
      bookingId: 'Mã lịch hẹn',
      duration: 'Thời lượng',
      bookingDate: 'Ngày khám',
      time: 'Giờ khám',
      queuePosition: 'Số thứ tự chờ',
      estimatedWait: 'Chờ dự kiến',
      invoiceNumber: 'Số hóa đơn',
      invoiceDate: 'Ngày phát hành',
      invoiceType: 'Loại hóa đơn',
      totalAmount: 'Tổng tiền',
      email: 'Tài khoản đăng nhập',
      tempPassword: 'Mật khẩu tạm thời',
    },
    booking: {
      action: 'Xem lịch hẹn của tôi',
      details: 'Thông tin lịch hẹn',
      notes: 'Trước khi đến khám',
      arrive: 'Vui lòng đến trước giờ hẹn 10 phút để làm thủ tục tiếp đón.',
      bring: 'Mang theo giấy tờ tùy thân và hồ sơ y tế, đơn thuốc cũ nếu có.',
      change:
        'Bạn có thể đổi hoặc hủy miễn phí trong mục Lịch hẹn cho đến giờ hẹn.',
      help: 'Nếu có thắc mắc, vui lòng liên hệ phòng khám để được hỗ trợ.',
    },
    verification: {
      subject: 'Mã xác nhận đăng ký - {brandName}',
      heading: 'Xác nhận tài khoản',
      intro:
        'Cảm ơn bạn đã đăng ký tài khoản tại {brandName}. Vui lòng dùng mã dưới đây để xác nhận email:',
      warningTitle: 'Lưu ý',
      warning:
        'Mã có hiệu lực trong 15 phút. Vui lòng không đưa mã này cho bất kỳ ai.',
      ignore: 'Nếu bạn không đăng ký tài khoản, vui lòng bỏ qua email này.',
    },
    passwordReset: {
      subject: 'Đặt lại mật khẩu - {brandName}',
      heading: 'Đặt lại mật khẩu',
      intro:
        'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn tại {brandName}. Vui lòng dùng mã dưới đây:',
      ignore:
        'Nếu bạn không yêu cầu việc này, vui lòng bỏ qua email. Mật khẩu của bạn vẫn giữ nguyên.',
    },
    welcome: {
      subject: 'Chào mừng bạn đến với {brandName}',
      heading: 'Tài khoản đã sẵn sàng',
      intro: 'Tài khoản của bạn tại {brandName} đã được kích hoạt. Bạn có thể:',
      book: 'Đặt lịch khám trực tuyến với bác sĩ và khung giờ bạn chọn.',
      queue: 'Theo dõi số thứ tự và thời gian chờ dự kiến.',
      records: 'Xem lại bệnh án, kết quả xét nghiệm, đơn thuốc và hóa đơn.',
      action: 'Đăng nhập',
    },
    tempPassword: {
      subject: 'Tài khoản {brandName} của bạn đã sẵn sàng',
      heading: 'Tài khoản và mật khẩu tạm thời',
      intro:
        'Nhân viên phòng khám đã tạo tài khoản {brandName} cho bạn. Thông tin đăng nhập:',
      warning: 'Bạn cần đổi mật khẩu này trong lần đăng nhập đầu tiên.',
      action: 'Đăng nhập và đổi mật khẩu',
    },
    bookingConfirmation: {
      subject: 'Đã xác nhận lịch hẹn - {brandName}',
      subjectPending: 'Lịch hẹn đang được xử lý - {brandName}',
      heading: 'Lịch hẹn khám',
      queuedTitle: 'Đang trong danh sách chờ',
      queued: 'Chúng tôi sẽ báo cho bạn ngay khi có bác sĩ trống.',
      pendingTitle: 'Đang xử lý',
      pending: 'Chúng tôi đã nhận lịch hẹn của bạn và đang sắp xếp lịch khám.',
      confirmedTitle: 'Đã xác nhận',
      confirmed: 'Lịch hẹn của bạn tại {brandName} đã được xác nhận.',
    },
    queuePromotion: {
      subject: 'Lịch hẹn của bạn đã được xác nhận - {brandName}',
      heading: 'Xác nhận lịch hẹn',
      statusTitle: 'Đã xác nhận',
      status:
        'Đã có chỗ trống. Lịch hẹn của bạn chuyển từ danh sách chờ sang xác nhận.',
    },
    bookingCancellation: {
      subject: 'Lịch hẹn đã hủy - {brandName}',
      heading: 'Hủy lịch hẹn',
      statusTitle: 'Đã hủy',
      status: 'Lịch hẹn của bạn tại {brandName} đã được hủy.',
      mistake:
        'Nếu bạn không yêu cầu hủy lịch này, vui lòng liên hệ phòng khám ngay.',
      action: 'Đặt lịch hẹn mới',
    },
    bookingMoved: {
      subject: 'Lịch hẹn của bạn đã đổi giờ - {brandName}',
      heading: 'Đổi giờ hẹn',
      statusTitle: 'Giờ mới',
      status: 'Lễ tân {brandName} đã chuyển lịch hẹn của bạn. Đây là giờ mới.',
      problem: 'Nếu giờ này không tiện, hãy gọi cho phòng khám.',
    },
    bookingReminder: {
      subject: 'Nhắc lịch khám của bạn - {brandName}',
      heading: 'Nhắc lịch khám',
      statusTitle: 'Sắp đến lịch khám',
      status: 'Bạn có lịch khám sắp tới tại {brandName}.',
    },
    postVisit: {
      subject: 'Hồ sơ của bạn đã sẵn sàng - {brandName}',
      heading: 'Hồ sơ của bạn đã sẵn sàng',
      intro:
        'Cảm ơn bạn đã đến {brandName}. Hồ sơ của bạn đã sẵn sàng. Hãy đăng nhập để xem.',
      action: 'Xem hồ sơ',
    },
    invoice: {
      subject: 'Hóa đơn {invoiceNumber} - {brandName}',
      heading: 'Hóa đơn dịch vụ',
      intro: 'Đây là hóa đơn cho các dịch vụ bạn đã dùng tại {brandName}.',
      details: 'Thông tin hóa đơn',
      action: 'Xem hóa đơn',
      help: 'Nếu có thắc mắc về chi phí, vui lòng liên hệ quầy thu ngân.',
    },
  },

  assistant: {
    HEALTH:
      'Tôi không trả lời được câu hỏi về triệu chứng, bệnh, thuốc hay kết quả xét nghiệm. Hãy gọi phòng khám để nói chuyện với nhân viên y tế, hoặc đặt lịch gặp bác sĩ.',
    DANGER:
      'Nếu đây là trường hợp khẩn cấp, hãy gọi 115 ngay hoặc đến khoa cấp cứu gần nhất. Đừng chờ trả lời ở đây và đừng đặt lịch.',
    UNAVAILABLE:
      'Trợ lý tạm thời không trả lời được. Bạn thử lại sau ít phút, hoặc gọi phòng khám.',
  },

  document: {
    titles: {
      RECORD: 'Bệnh án ngoại trú',
      PRESCRIPTION: 'Đơn thuốc',
      REPLACEMENT: 'Đơn thuốc thay thế',
      SUMMARY: 'Tóm tắt hồ sơ bệnh án',
      TRANSFER: 'Phiếu chuyển cơ sở khám bệnh, chữa bệnh',
      ADDENDUM: 'Bổ sung hồ sơ bệnh án',
    },
    form: 'Mẫu 15/BV-01',
    visitCode: 'Số ngoại trú',
    patientCode: 'Mã người bệnh',
    prescriptionCode: 'Mã đơn thuốc',
    codeLater: 'Có sau khi ký',
    phoneNumber: 'Điện thoại',
    notWritten: 'Chưa ghi',
    none: 'Không',
    parts: {
      person: 'I. Hành chính',
      reason: 'II. Lý do vào khám',
      history: 'III. Hỏi bệnh',
      exam: 'IV. Khám bệnh',
      specialties: 'Khám chuyên khoa trong cùng lần khám',
      summary: 'Tổng kết bệnh án',
      addenda: 'Bổ sung, đính chính sau khi ký',
      addendumReason: 'Lý do bổ sung, đính chính',
      addendumContent: 'Nội dung bổ sung, đính chính',
      medicines: 'Thuốc điều trị',
      advice: 'Lời dặn',
      course: 'Diễn biến và khám bệnh',
      results: 'Kết quả cận lâm sàng có giá trị',
      diagnosis: 'Chẩn đoán',
      treatment: 'Điều trị',
      recordSummary: 'Tóm tắt bệnh án',
      transfer: 'Chuyển cơ sở',
      commitment: 'Cam kết của người bệnh hoặc người đại diện',
    },
    fullName: 'Họ và tên',
    born: 'Ngày sinh',
    age: '{years} tuổi',
    ageMonths: '{months} tháng tuổi',
    gender: 'Giới tính',
    genders: { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' },
    nationalId: 'Số định danh',
    occupation: 'Nghề nghiệp',
    ethnicity: 'Dân tộc',
    nationality: 'Quốc tịch',
    address: 'Địa chỉ',
    arrivedAt: 'Đến khám lúc',
    addedTo: 'Bổ sung cho bệnh án số',
    recordSignedAt: 'Bệnh án ký lúc',
    illness: 'Quá trình bệnh lý',
    ownHistory: 'Tiền sử bản thân',
    allergies: 'Dị ứng',
    allergiesNone: 'Đã hỏi, không có',
    allergiesUnknown: 'Chưa hỏi được',
    familyHistory: 'Tiền sử gia đình',
    general: 'Toàn thân',
    vitals: {
      pulse: 'Mạch',
      temperature: 'Nhiệt độ',
      bloodPressure: 'Huyết áp',
      breathing: 'Nhịp thở',
      weight: 'Cân nặng',
      oxygen: 'Độ bão hòa oxy',
      perMinute: 'lần/phút',
      notMeasured: 'Chưa đo',
    },
    organs: {
      heart: 'Tuần hoàn',
      lungs: 'Hô hấp',
      abdomen: 'Tiêu hóa',
      kidneys: 'Thận, tiết niệu, sinh dục',
      nerves: 'Thần kinh, tâm thần',
      joints: 'Cơ, xương, khớp',
      ent: 'Tai, mũi, họng',
      teeth: 'Răng, hàm, mặt',
      eyes: 'Mắt',
      endocrine: 'Nội tiết, dinh dưỡng',
      gynecology: 'Phụ khoa',
      other: 'Khác',
    },
    testResults: 'Tóm tắt kết quả cận lâm sàng',
    notDone: 'Có chỉ định nhưng không làm',
    flags: {
      LOW: 'thấp',
      HIGH: 'cao',
      CRITICAL_LOW: 'rất thấp',
      CRITICAL_HIGH: 'rất cao',
    },
    firstDiagnosis: 'Chẩn đoán ban đầu',
    procedures: 'Đã xử lý',
    mainDiagnosis: 'Bệnh chính',
    otherDiagnoses: 'Bệnh kèm theo',
    treatment: 'Phương pháp điều trị',
    noMedicine: 'Không dùng thuốc',
    outcome: 'Tình trạng khi ra về',
    outcomes: {
      STABLE_HOME: 'Ổn định, về nhà',
      IMPROVED_OUTPATIENT: 'Đỡ, điều trị ngoại trú',
      UNCHANGED: 'Không thay đổi',
      WORSE_TRANSFERRED: 'Nặng hơn, chuyển cơ sở khác',
      PATIENT_REQUEST: 'Về theo yêu cầu của người bệnh',
    },
    nextSteps: 'Hướng điều trị tiếp',
    followUp: 'Tái khám khoảng {date}.',
    medicineCount: 'Cộng {number} khoản',
    dose: 'mỗi lần {dose}',
    days: 'trong {number} ngày',
    routes: {
      ORAL: 'Uống',
      SUBLINGUAL: 'Ngậm dưới lưỡi',
      TOPICAL: 'Bôi ngoài da',
      INHALED: 'Hít',
      EYE_DROPS: 'Nhỏ mắt',
      EAR_DROPS: 'Nhỏ tai',
      NASAL: 'Xịt hoặc nhỏ mũi',
      RECTAL: 'Đặt hậu môn',
      VAGINAL: 'Đặt âm đạo',
      IM: 'Tiêm bắp',
      IV: 'Tiêm tĩnh mạch',
      SC: 'Tiêm dưới da',
    },
    frequencies: {
      ONCE_DAILY: 'ngày 1 lần',
      TWICE_DAILY: 'ngày 2 lần',
      THREE_DAILY: 'ngày 3 lần',
      FOUR_DAILY: 'ngày 4 lần',
      EVERY_4H: 'cách 4 giờ một lần',
      EVERY_6H: 'cách 6 giờ một lần',
      EVERY_8H: 'cách 8 giờ một lần',
      EVERY_12H: 'cách 12 giờ một lần',
      ONCE_WEEKLY: 'tuần 1 lần',
      AS_NEEDED: 'khi cần',
    },
    timings: {
      MORNING: 'buổi sáng',
      NOON: 'buổi trưa',
      EVENING: 'buổi tối',
      BEDTIME: 'trước khi ngủ',
      BEFORE_MEAL: 'trước ăn',
      WITH_MEAL: 'trong bữa ăn',
      AFTER_MEAL: 'sau ăn',
    },
    accompaniedBy: 'Người đưa trẻ đến khám',
    replaces:
      'Thay cho đơn {code}. Lý do: {reason}. Ngừng dùng thuốc theo đơn cũ.',
    replaced: 'Đơn này không còn hiệu lực. Đã được thay bằng đơn {code}.',
    followOrder: 'Dùng thuốc đúng đơn.',
    warning:
      'Có dấu hiệu bất thường khi dùng thuốc, gọi phòng khám hoặc đến cơ sở y tế gần nhất. Mua thuốc trong 5 ngày kể từ ngày kê.',
    bringAgain: 'Khám lại xin mang theo đơn này.',
    emergency: 'Chuyển cấp cứu',
    dear: 'Kính gửi',
    introduces: '{clinic} trân trọng giới thiệu:',
    clinicalSigns: 'Dấu hiệu lâm sàng',
    done: 'Đã xử trí, thuốc đã dùng',
    prescribed: 'Thuốc đã kê',
    condition: 'Tình trạng lúc chuyển',
    transferReason: 'Lý do chuyển',
    transferReasons: {
      BEYOND_CAPABILITY: 'Vượt khả năng chuyên môn của phòng khám',
      TECHNICAL_LEVEL: 'Theo phân cấp chuyên môn kỹ thuật',
      PATIENT_REQUEST: 'Theo yêu cầu của người bệnh hoặc người đại diện',
    },
    plan: 'Hướng điều trị',
    planByReceiver: 'Theo nơi nhận',
    transport: 'Phương tiện vận chuyển',
    transports: {
      AMBULANCE_115: 'Xe cấp cứu 115',
      RECEIVER_AMBULANCE: 'Xe cấp cứu của nơi nhận',
      ON_OWN: 'Người bệnh tự đi',
    },
    companion: 'Người hộ tống',
    contact: 'Đã liên hệ nơi nhận',
    commitment:
      'Tôi yêu cầu chuyển cơ sở khám bệnh, chữa bệnh và tự chịu trách nhiệm về việc chuyển này.',
    commitmentSign: 'Họ tên, quan hệ với người bệnh, ký tên, ngày giờ:',
    doctor: 'Bác sĩ khám bệnh',
    prescriber: 'Bác sĩ kê đơn',
    representative: 'Đại diện cơ sở, bác sĩ điều trị',
    signedAt: 'Ký lúc {time}',
    unsigned: 'Chưa ký',
    license: 'Chứng chỉ hành nghề {number}',
  },

  /** The Excel file of the revenue report. */
  report: {
    byDay: 'Theo ngày',
    byMonth: 'Theo tháng',
    byDoctor: 'Theo bác sĩ',
    byService: 'Theo dịch vụ',
    byMethod: 'Theo cách trả',
    basis: 'Tiền đã thu trừ tiền đã hoàn, tính bằng đồng',
    day: 'Ngày',
    month: 'Tháng',
    doctor: 'Bác sĩ',
    service: 'Dịch vụ',
    method: 'Cách trả tiền',
    visits: 'Lượt khám',
    receipts: 'Phiếu thu',
    count: 'Số lần',
    consultation: 'Khám bệnh',
    services: 'Dịch vụ',
    ordered: 'Dịch vụ chỉ định',
    medicine: 'Thuốc',
    other: 'Khoản khác',
    discount: 'Miễn giảm',
    refunded: 'Đã hoàn',
    net: 'Thực thu',
    total: 'Tổng cộng',
    medicineRow: 'Thuốc, không chia theo bác sĩ',
    otherRow: 'Không gắn với bác sĩ',
  },
  receipt: {
    title: 'PHIẾU THU',
    refundTitle: 'PHIẾU HOÀN TIỀN',
    time: 'Thời gian',
    patient: 'Bệnh nhân',
    patientCode: 'Mã bệnh nhân',
    visit: 'Lượt khám',
    consultation: 'Phí khám',
    discount: 'Giảm',
    total: 'Đã thu',
    refunded: 'Đã hoàn',
    method: 'Hình thức',
    methods: {
      CASH: 'Tiền mặt',
      BANK_TRANSFER: 'Chuyển khoản',
      CARD: 'Thẻ',
      INSURANCE: 'Bảo hiểm',
    },
    cashier: 'Thu ngân',
    inWords: 'Bằng chữ',
    cashGiven: 'Khách đưa',
    change: 'Trả lại',
    reprint: 'BẢN IN LẠI LẦN {number}',
    original: 'Theo phiếu thu',
    signature: 'Người nhận tiền ký tên',
    notInvoice: 'Phiếu này không thay cho hóa đơn điện tử.',
  },

  messages: {
    loginCode:
      '{clinic}: mã đăng nhập của bạn là {code}, dùng trong {minutes} phút. Không đưa mã cho ai, kể cả nhân viên phòng khám.',
    reminder:
      '{clinic}: bạn có lịch hẹn ngày {date} lúc {time}. Mã {code}. Cần đổi lịch, hãy đăng nhập hoặc gọi {phone}.',
    moved:
      '{clinic}: lịch hẹn {code} của bạn đã chuyển sang ngày {date} lúc {time}. Nếu không tiện, hãy gọi {phone}.',
  },

  signedPdf: {
    seal: 'Mã băm của bệnh án (SHA-256): {hash}',
    addendumSeal: 'Mã băm của phần bổ sung, nối với bệnh án (SHA-256): {hash}',
    simulated: 'Chữ ký mô phỏng, chỉ để dùng thử. Không có giá trị pháp lý.',
    page: 'Trang {page}/{total}',
  },

  nationalPrescription: {
    outpatient: 'Ngoại trú',
    unknownAddress: 'Chưa ghi nhận',
  },

  taxInvoice: {
    kinds: {
      SINGLE: 'HÓA ĐƠN ĐIỆN TỬ',
      DAILY: 'HÓA ĐƠN ĐIỆN TỬ',
      REPLACEMENT: 'HÓA ĐƠN ĐIỆN TỬ THAY THẾ',
      ADJUSTMENT: 'HÓA ĐƠN ĐIỆN TỬ ĐIỀU CHỈNH',
    },
    waiting:
      'Hóa đơn đang chờ gửi đi. Bản này để xem trước, chưa có giá trị kê khai thuế.',
    sample:
      'Hóa đơn mẫu, không có giá trị kê khai thuế. Do hệ thống mô phỏng tạo ra.',
    official: 'Số hóa đơn',
    authority: 'Mã của cơ quan thuế',
    lookup: 'Mã tra cứu',
    taxCode: 'Mã số thuế',
    buyer: 'Người mua',
    address: 'Địa chỉ',
    original: 'Theo hóa đơn',
    reason: 'Lý do',
    number: 'STT',
    name: 'Tên dịch vụ, hàng hóa',
    quantity: 'Số lượng',
    amount: 'Thành tiền',
    total: 'Tổng cộng',
  },

  invoiceExport: {
    invoiceNumber: 'Số hóa đơn',
    bookingCode: 'Mã lịch hẹn',
    patientName: 'Tên bệnh nhân',
    patientCode: 'Mã bệnh nhân',
    invoiceType: 'Loại hóa đơn',
    totalAmount: 'Tổng tiền (VND)',
    paidAmount: 'Đã thanh toán (VND)',
    status: 'Trạng thái',
    paidAt: 'Ngày thanh toán',
  },
};
