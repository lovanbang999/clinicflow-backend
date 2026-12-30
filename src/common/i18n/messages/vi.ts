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
      title: 'Lịch hẹn đang được xử lý',
      content: 'Lịch hẹn {serviceName} của bạn đang được xử lý.',
    },
    BOOKING_CONFIRMED: {
      title: 'Lịch hẹn đã được xác nhận',
      content: 'Lịch hẹn {serviceName} của bạn đã được xác nhận.',
    },
    BOOKING_PROMOTED: {
      title: 'Lịch hẹn đã được xác nhận',
      content:
        'Lịch hẹn {serviceName} của bạn đã chuyển từ danh sách chờ sang xác nhận.',
    },
    BOOKING_CANCELLED: {
      title: 'Lịch hẹn đã bị hủy',
      content: 'Lịch hẹn {serviceName} ngày {date} đã bị hủy.',
    },
    BOOKING_REMINDER: {
      title: 'Nhắc lịch khám',
      content: 'Bạn có lịch hẹn {serviceName} ngày {date}, lúc {time}.',
    },
    PRESCRIPTION_READY: {
      title: 'Đơn thuốc đã sẵn sàng',
      content: 'Đơn thuốc cho lần khám {serviceName} đã sẵn sàng.',
    },
    VISIT_FINISHED: {
      title: 'Đã khám xong',
      content: 'Cảm ơn bạn đã đến {brandName}. Lần khám {serviceName} đã xong.',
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
      doctorName: 'Bác sĩ',
      serviceName: 'Dịch vụ',
      duration: 'Thời lượng',
      bookingDate: 'Ngày khám',
      time: 'Giờ khám',
      queuePosition: 'Số thứ tự chờ',
      estimatedWait: 'Chờ dự kiến',
      diagnosisName: 'Chẩn đoán',
      invoiceNumber: 'Số hóa đơn',
      invoiceDate: 'Ngày phát hành',
      invoiceType: 'Loại hóa đơn',
      totalAmount: 'Tổng tiền',
      email: 'Tài khoản đăng nhập',
      tempPassword: 'Mật khẩu tạm thời',
    },
    booking: {
      details: 'Thông tin lịch hẹn',
      notes: 'Trước khi đến khám',
      arrive: 'Vui lòng đến trước giờ hẹn 10 phút để làm thủ tục tiếp đón.',
      bring: 'Mang theo giấy tờ tùy thân và hồ sơ y tế, đơn thuốc cũ nếu có.',
      change: 'Nếu cần đổi hoặc hủy lịch, vui lòng báo trước ít nhất 24 giờ.',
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
      action: 'Xem lịch hẹn của tôi',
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
    bookingReminder: {
      subject: 'Nhắc lịch khám của bạn - {brandName}',
      heading: 'Nhắc lịch khám',
      statusTitle: 'Sắp đến lịch khám',
      status: 'Bạn có lịch khám sắp tới tại {brandName}.',
    },
    postVisit: {
      subject: 'Đã khám xong - {brandName}',
      subjectPrescription: 'Đơn thuốc của bạn đã sẵn sàng - {brandName}',
      heading: 'Kết quả lần khám',
      intro:
        'Cảm ơn bạn đã đến {brandName}. Buổi khám với bác sĩ {doctorName} đã xong.',
      details: 'Tóm tắt lần khám',
      prescriptionTitle: 'Nhận thuốc',
      prescription:
        'Bác sĩ đã kê đơn thuốc cho bạn. Bạn có thể nhận thuốc tại quầy thuốc của phòng khám.',
      records:
        'Đăng nhập tài khoản để xem lại bệnh án, kết quả xét nghiệm và đơn thuốc.',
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
    cannotAnswer:
      'Xin lỗi, tôi chưa xử lý được yêu cầu này. Vui lòng thử lại hoặc liên hệ lễ tân.',
    askAgain:
      'Xin lỗi, tôi chưa xử lý được yêu cầu này. Vui lòng thử lại hoặc hỏi cụ thể hơn.',
    busy: 'Trợ lý đang nhận quá nhiều câu hỏi. Vui lòng thử lại sau ít phút hoặc gọi phòng khám.',
    offline:
      'Trợ lý đang tạm ngừng. Vui lòng gọi phòng khám để được tư vấn trực tiếp.',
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
    notInvoice: 'Phiếu này không thay cho hóa đơn điện tử.',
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
