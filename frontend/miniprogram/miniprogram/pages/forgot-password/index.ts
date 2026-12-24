interface ForgotData {
  studentId: string;
}

interface ForgotMethods {
  onStudentIdInput(event: { detail: { value: string } }): void;
  onGoLoginTap(): void;
}

Page<ForgotData, ForgotMethods>({
  data: {
    studentId: '',
  },

  onStudentIdInput(event) {
    this.setData({ studentId: event.detail.value });
  },

  onGoLoginTap() {
    wx.reLaunch({ url: '/pages/index/index' });
  },
});
