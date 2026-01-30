sap.ui.define(["./BaseController"], function (BaseController) {
  "use strict";

  return BaseController.extend(
    "com.borusan.ascSpQuotation.controller.DetailObjectNotFound",
    {
      onNavBack: function () {
        // eslint-disable-next-line sap-no-history-manipulation
        this.getRouter().navTo("list", {}, true);
        //history.go(-1);
      },
    }
  );
});
