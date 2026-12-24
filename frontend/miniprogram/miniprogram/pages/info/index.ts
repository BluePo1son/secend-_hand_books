interface InfoSection {
  heading: string;
  paragraphs: string[];
}

interface InfoContent {
  title: string;
  updated: string;
  sections: InfoSection[];
}

const CONTENTS: Record<string, InfoContent> = {
  safety: {
    title: '交易安全须知',
    updated: '线下当面交易，平台不代收货款、不收取定金。',
    sections: [
      {
        heading: '当面验书',
        paragraphs: [
          '请选择校内公共地点，在约定时段内当面核对书名、版次、成色与附件。',
          '成色为卖家自述，平台书封为示意图、非实物照片，一切以实物为准。',
        ],
      },
      {
        heading: '当面付款',
        paragraphs: [
          '确认无误后再付款，书款由双方线下当面结清；平台不提供担保交易，也不收取任何费用。',
          '不要提前转账、支付定金或点击陌生链接。',
        ],
      },
      {
        heading: '遇到问题',
        paragraphs: [
          '发现虚假信息、违禁书目或骚扰行为，可在书目详情或消息页发起举报。',
          '对处置结果有异议，可在“处置记录与申诉”中提交本人申诉。',
        ],
      },
    ],
  },
  privacy: {
    title: '隐私政策摘要',
    updated: '适用于书巷校内二手书流转小程序',
    sections: [
      {
        heading: '我们收集什么',
        paragraphs: [
          '学号仅用于与学校在册名册比对核验身份，服务端只保存学号哈希与脱敏形式，不向其他用户展示。',
          '密码仅保存加盐哈希，不记录明文；公开页只展示昵称、预设头像、认证标识与成交数。',
          '搜索历史仅保存在本机当前账号下，可随时清空。',
        ],
      },
      {
        heading: '我们如何使用',
        paragraphs: [
          '用于登录、身份核验、书目展示、留言与预约履约，以及违规内容的处置与申诉。',
          '不将学号、姓名、院系、手机号用于非必要分析，不向其他用户公开。',
        ],
      },
      {
        heading: '你的权利',
        paragraphs: [
          '可在“个人资料”修改昵称与预设头像，在“修改密码”后退出其他设备会话。',
          '账号注销与数据删除按合规留存规则处理，详见“账号注销与数据删除”。',
        ],
      },
    ],
  },
  terms: {
    title: '用户协议摘要',
    updated: '使用书巷即表示同意以下约定',
    sections: [
      {
        heading: '账号',
        paragraphs: [
          '仅限本校在册学生使用，一个学号只能对应一个有效账号；不得借用、转卖账号或代他人发布。',
          '请妥善保管密码，连续多次登录失败会临时锁定账号。',
        ],
      },
      {
        heading: '发布与交易',
        paragraphs: [
          '书目信息须真实、完整，不得发布违禁书目、虚假信息或引流广告。',
          '平台仅提供信息展示与线下交易撮合，不代收货款、不担保交易。',
        ],
      },
      {
        heading: '违规处理',
        paragraphs: [
          '对违规书目可强制下架或永久移除，对违规账号可限制发布、留言、预约直至封禁。',
          '处置会保留记录并支持本人在规定期限内申诉。',
        ],
      },
    ],
  },
  delete: {
    title: '账号注销与数据删除',
    updated: '账号注销生效后不可恢复，请谨慎操作。',
    sections: [
      {
        heading: '如何申请',
        paragraphs: [
          '当前版本请通过校内运营服务点人工核验身份后提交注销申请；在线自助入口将在后续版本开放。',
          '运营核验后会在合理期限内处理并告知结果。',
        ],
      },
      {
        heading: '处理范围',
        paragraphs: [
          '注销生效后无法再登录；本机搜索历史将随退出清除。',
          '历史书目与交易记录按合规留存规则处理，法律法规要求留存的记录不会立即删除。',
          '在售书目与待处理预约会在注销生效前按规则下架或结束。',
        ],
      },
    ],
  },
};

const FALLBACK: InfoContent = {
  title: '说明',
  updated: '',
  sections: [],
};

type InfoData = InfoContent;

interface InfoMethods {
  onLoad(options: { type?: string }): void;
}

Page<InfoData, InfoMethods>({
  data: { ...FALLBACK },

  onLoad(options) {
    const content = CONTENTS[options.type ?? ''] ?? FALLBACK;
    this.setData({ ...content });
    wx.setNavigationBarTitle({ title: content.title });
  },
});
