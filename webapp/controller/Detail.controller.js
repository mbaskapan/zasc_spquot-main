sap.ui.define(
  [
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "../model/formatter",
    "sap/m/library",
    "sap/ui/core/BusyIndicator",
    "sap/m/MessageBox",
    "sap/ui/core/message/ControlMessageProcessor",
    "sap/ui/core/Core",
    "sap/ui/core/message/Message",
    "sap/ui/core/library",
    "sap/m/MessagePopover",
    "sap/m/MessagePopoverItem",
    "sap/m/MessageToast",
    "sap/ui/core/format/DateFormat",
    "sap/viz/ui5/data/FlattenedDataset",
    "sap/viz/ui5/controls/common/feeds/FeedItem",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/export/Spreadsheet"
  ],
  function (
    BaseController,
    JSONModel,
    formatter,
    mobileLibrary,
    BusyIndicator,
    MessageBox,
    ControlMessageProcessor,
    Core,
    Message,
    coreLibrary,
    MessagePopover,
    MessagePopoverItem,
    MessageToast,
    DateFormat,
    FlattenedDataset,
    FeedItem,
    Filter,
    FilterOperator,
    Spreadsheet
  ) {
    "use strict";

    // shortcut for sap.m.URLHelper
    var URLHelper = mobileLibrary.URLHelper;
    var MessageType = coreLibrary.MessageType;

    return BaseController.extend(
      "com.borusan.ascSpQuotation.controller.Detail",
      {
        formatter: formatter,

        /* =========================================================== */
        /* lifecycle methods                                           */
        /* =========================================================== */

        onInit: function () {
          // Model used to manipulate control states. The chosen values make sure,
          // detail page is busy indication immediately so there is no break in
          // between the busy indication for loading the view's meta data
          var oViewModel = new JSONModel({
            busy: false,
            delay: 0,
            editButton: false,
            saveButton: false,
            cancelButton: false,
            ScreenCount: 0,
            pageTitle: "",
            messageCount: 0,
            hasErrors: false,
            soldToPartnerInputEnabled: true
          });

          // Initialize SoldToPartySuggest model for smart search
          var oSuggestModel = new JSONModel([]);
          this.getView().setModel(oSuggestModel, "SoldToPartySuggest");

          // Initialize ScreenId model from URL parameters
          var oUrlParams = new URLSearchParams(window.location.search);
          var sScreenId = oUrlParams.get("screenId");
          var oScreenIdModel = new JSONModel({
            screenId: sScreenId
          });
          this.getView().setModel(oScreenIdModel, "screenIdModel");

          this.getRouter()
            .getRoute("object")
            .attachPatternMatched(this._onObjectMatched, this);
          this.getRouter()
            .getRoute("new_document")
            .attachPatternMatched(this._onObjectMatched, this);

          this.setModel(oViewModel, "detailView");

          this.getOwnerComponent()
            .getModel()
            .metadataLoaded()
            .then(this._onMetadataLoaded.bind(this));
        },

        /* =========================================================== */
        /* event handlers                                              */
        /* =========================================================== */

        /**
         * Handler for Organization value help request.
         * Opens the organization selection dialog.
         */
        onOrgValueHelpRequest: function () {
          var that = this;
          var oView = this.getView();

          var sProcessType = this.oDataView.Header.ProcessType;
          var sDealerId = this.oDataView.Header.Zzfld000093;
          var sScreenId = this.oDataView.Header.ScreenId;

          console.log("onOrgValueHelpRequest - sScreenId:", sScreenId);
          console.log("onOrgValueHelpRequest - sProcessType:", sProcessType);
          console.log("onOrgValueHelpRequest - sDealerId:", sDealerId);

          this._fetchOrgList(sProcessType, sDealerId, sScreenId).then(function (aOrgs) {
            if (!that._oOrgDialog) {
              that._oOrgDialog = sap.ui.xmlfragment(
                "com.borusan.ascSpQuotation.fragments.OrgSelectionDialog",
                that
              );
              oView.addDependent(that._oOrgDialog);
            }

            var oJsonModel = new sap.ui.model.json.JSONModel(aOrgs);
            that._oOrgDialog.setModel(oJsonModel, "Organisations");
            that._oOrgDialog.open();
          });
        },

        _fetchOrgList: function (sProcessType, sDealerId, sScreenId) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sDealerId) {
              GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
            }

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }

            // User Request: Add SetPrevData to filters if authenticating from Talep button
            var bSetPrevData = that.oDataView.Header ? that.oDataView.Header.SetPrevData : false;
            if (bSetPrevData) {
              GeneralFilters.push(new Filter("SetPrevData", FilterOperator.EQ, "X"));
            }

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            if (sScreenId) {
              GeneralFilters.push(new Filter("SCREEN_ID", FilterOperator.EQ, sScreenId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ORGMAN",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            BusyIndicator.show();

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                BusyIndicator.hide();
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aOrgs = oParsed.ORGMAN || [];
                    resolve(aOrgs);
                  } else {
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error: ", e);
                  resolve([]);
                }
              },
              error: function (oError) {
                BusyIndicator.hide();
                reject(oError);
              },
            });
          });
        },

        onOrgItemPress: function (oEvent) {
          var oSelectedItem = oEvent.getParameter("listItem");

          if (!oSelectedItem) {
            return;
          }

          var oCtx = oSelectedItem.getBindingContext("Organisations");
          var oData = oCtx.getObject();

          // Update Organization in dealerModel
          this.oDataView.Organization = {
            SalesOrg: oData.SalesOrg,
            SalesOrgText: oData.SalesOrgText,
            SalesOffice: oData.SalesOffice,
            SalesOfficeText: oData.SalesOfficeText,
            SalesOrgResp: oData.SalesOrgResp,
            SalesOrgRespText: oData.SalesOrgRespText,
            DisChannel: oData.DisChannel,
            DisChannelText: oData.DisChannelText,
            Division: oData.Division,
            DivisionText: oData.DivisionText
          };

          // Clear dependent fields when organization changes
          this.getModel("dealerModel").setProperty("/Header/Segment", ""); // Clear Segment
          this.getModel("dealerModel").setProperty("/Header/SubSegment", ""); // Clear Subsegment
          this.oDataView.SegmentList = [];
          this.oDataView.SubsegmentList = [];

          this.getModel("dealerModel").refresh();

          this._oOrgDialog.close();

          // Fetch updated Segment list based on new organization
          this._getSegmentList();
        },

        onOrgSearch: function (oEvent) {
          var sValue = oEvent.getParameter("newValue");
          var oFilter = new Filter([
            new Filter("SalesOrgText", FilterOperator.Contains, sValue),
            new Filter("SalesOfficeText", FilterOperator.Contains, sValue),
            new Filter("SalesOrgRespText", FilterOperator.Contains, sValue),
            new Filter("DisChannelText", FilterOperator.Contains, sValue),
            new Filter("DivisionText", FilterOperator.Contains, sValue)
          ], false); // OR filter

          var oBinding = sap.ui.getCore().byId("orgTable").getBinding("items");
          oBinding.filter([oFilter]);
        },

        onOrgCancel: function () {
          if (this._oOrgDialog) {
            this._oOrgDialog.close();
          }
          // Clear current selection/filter state if needed or leave as is
          var oTable = sap.ui.getCore().byId("orgTable");
          if (oTable) {
            var oBinding = oTable.getBinding("items");
            if (oBinding) {
              oBinding.filter([]);
            }
          }
          var oSearchField = sap.ui.getCore().byId("orgSearchField");
          if (oSearchField) {
            oSearchField.setValue("");
          }
        },

        /**
         * Fetches the Segment list from GenericVH service.
         * Parameters: GUID, SALES_ORG, SALES_ORG_RESP, PROCESS_TYPE, SOLD_TO_PARTY
         * @private
         */
        _getSegmentList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";
          var sSalesOrgResp = this.oDataView.Organization ? this.oDataView.Organization.SalesOrgResp : "";
          var sSoldToPartner = this.oDataView.Header ? this.oDataView.Header.SoldToPartner : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }
            if (sSalesOrgResp) {
              GeneralFilters.push(new Filter("SALES_ORG_RESP", FilterOperator.EQ, sSalesOrgResp));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSoldToPartner) {
              GeneralFilters.push(new Filter("SOLD_TO_PARTY", FilterOperator.EQ, sSoldToPartner));
            }
            // ZYPS_TALEP_IMPLEMENTATION: Eğer elimizde Segment varsa parametre olarak ekle
            var sSegment = that.oDataView.Header ? that.oDataView.Header.Segment : "";
            if (sSegment) {
              GeneralFilters.push(new Filter("ZZFLD1000BU", FilterOperator.EQ, sSegment));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ZZFLD1000BU", // Segment field name
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              headers: {
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0"
              },
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aSegments = oParsed.ZZFLD1000BU || [];

                    that.oDataView.SegmentList = aSegments.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/SegmentList", that.oDataView.SegmentList);
                    }
                    resolve(aSegments);
                  } else {
                    that.oDataView.SegmentList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Segment): ", e);
                  that.oDataView.SegmentList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Segment list:", oError);
                that.oDataView.SegmentList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Subsegment list from GenericVH service based on selected segment.
         * Parameters: GUID, ZZFLD1000BU (selected segment), SALES_ORG, SALES_ORG_RESP, PROCESS_TYPE, SOLD_TO_PARTY
         * @private
         */
        _getSubsegmentList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";
          var sSalesOrgResp = this.oDataView.Organization ? this.oDataView.Organization.SalesOrgResp : "";
          var sSoldToPartner = this.oDataView.Header ? this.oDataView.Header.SoldToPartner : "";
          var sSegment = this.oDataView.Header ? this.oDataView.Header.Segment : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sSegment) {
              GeneralFilters.push(new Filter("ZZFLD1000BU", FilterOperator.EQ, sSegment));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }
            if (sSalesOrgResp) {
              GeneralFilters.push(new Filter("SALES_ORG_RESP", FilterOperator.EQ, sSalesOrgResp));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSoldToPartner) {
              GeneralFilters.push(new Filter("SOLD_TO_PARTY", FilterOperator.EQ, sSoldToPartner));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ZZBFLD000000", // Subsegment field name
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aSubsegments = oParsed.ZZBFLD000000 || [];

                    that.oDataView.SubsegmentList = aSubsegments.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/SubsegmentList", that.oDataView.SubsegmentList);
                    }
                    resolve(aSubsegments);
                  } else {
                    that.oDataView.SubsegmentList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Subsegment): ", e);
                  that.oDataView.SubsegmentList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Subsegment list:", oError);
                that.oDataView.SubsegmentList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Handler for Segment Select change event.
         * Clears the current subsegment and fetches new subsegment list.
         * @param {sap.ui.base.Event} oEvent - The selection change event
         */
        onSegmentChange: function (oEvent) {
          // Clear subsegment when segment changes
          this.getModel("dealerModel").setProperty("/Header/SubSegment", "");
          this.oDataView.SubsegmentList = [];
          this.getModel("dealerModel").refresh();

          // Fetch new subsegment list
          this._getSubsegmentList();
        },

        /**
         * Handler for Equipment Serial No ComboBox selection change.
         * Auto-populates the Equipment Model field based on selected serial number.
         * @param {sap.ui.base.Event} oEvent - The selection change event
         */
        onEquiSernrChange: function (oEvent) {
          var oSelectedItem = oEvent.getParameter("selectedItem");
          if (oSelectedItem) {
            var oContext = oSelectedItem.getBindingContext("dealerModel");
            if (oContext) {
              var oData = oContext.getObject();
              // Auto-populate fields based on selected EquiSernr
              this.getModel("dealerModel").setProperty("/Header/EquiSernr", oData.EquiSernr || "");
              this.getModel("dealerModel").setProperty("/Header/EquiModel", oData.EquiModel || "");
            }
          }
        },

        /**
         * Fetches the Source list from GenericVH service.
         * @private
         */
        _getSourceList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "SOURCE",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aSource = oParsed.SOURCE || [];

                    that.oDataView.SourceList = aSource.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/SourceList", that.oDataView.SourceList);
                    }
                    resolve(aSource);
                  } else {
                    that.oDataView.SourceList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Source): ", e);
                  that.oDataView.SourceList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Source list:", oError);
                that.oDataView.SourceList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Priority list from GenericVH service.
         * @private
         */
        _getPriorityList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "PRIORITY",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aPriority = oParsed.PRIORITY || [];

                    that.oDataView.PriorityList = aPriority.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/PriorityList", that.oDataView.PriorityList);
                    }
                    resolve(aPriority);
                  } else {
                    that.oDataView.PriorityList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Priority): ", e);
                  that.oDataView.PriorityList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Priority list:", oError);
                that.oDataView.PriorityList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the VH_DLV_METHOD list from GenericVH service.
         * @private
         */
        _getVhDlvMethodList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "VH_DLV_METHOD",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aVhDlvMethod = oParsed.VH_DLV_METHOD || [];

                    that.oDataView.VhDlvMethodList = aVhDlvMethod.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/VhDlvMethodList", that.oDataView.VhDlvMethodList);
                    }
                    resolve(aVhDlvMethod);
                  } else {
                    that.oDataView.VhDlvMethodList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (VH_DLV_METHOD): ", e);
                  that.oDataView.VhDlvMethodList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching VH_DLV_METHOD list:", oError);
                that.oDataView.VhDlvMethodList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the SHIPMENT_METHOD list from GenericVH service.
         * @private
         */
        _getShipmentMethodList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "SHIPMENT_METHOD",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aShipmentMethod = oParsed.SHIPMENT_METHOD || [];

                    that.oDataView.ShipmentMethodList = aShipmentMethod.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/ShipmentMethodList", that.oDataView.ShipmentMethodList);
                    }
                    resolve(aShipmentMethod);
                  } else {
                    that.oDataView.ShipmentMethodList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (SHIPMENT_METHOD): ", e);
                  that.oDataView.ShipmentMethodList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching SHIPMENT_METHOD list:", oError);
                that.oDataView.ShipmentMethodList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Status list from GenericVH service.
         * @private
         */
        _getStatusList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "STATUS",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aStatus = oParsed.STATUS || [];

                    that.oDataView.StatusList = aStatus.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    // Ensure E0001 (Açık) exists in the list for default selection
                    var bFound = that.oDataView.StatusList.some(function (o) { return o.Key === "E0001"; });
                    if (!bFound) {
                      that.oDataView.StatusList.unshift({ Key: "E0001", Value: "Açık" });
                    }

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/StatusList", that.oDataView.StatusList);
                    }
                    resolve(aStatus);
                  } else {
                    that.oDataView.StatusList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Status): ", e);
                  that.oDataView.StatusList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Status list:", oError);
                that.oDataView.StatusList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Payment Terms list from GenericVH service.
         * Parameters: GUID, PROCESS_TYPE, SALES_ORG, PMNTTRMS
         * @private
         */
        _getPaymentTermsList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";
          var sPmnttrms = this.oDataView.Header ? this.oDataView.Header.Pmnttrms : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }
            if (sPmnttrms) {
              GeneralFilters.push(new Filter("PMNTTRMS", FilterOperator.EQ, sPmnttrms));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "PMNTTRMS",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aPaymentTerms = oParsed.PMNTTRMS || [];

                    that.oDataView.PaymentTermsList = aPaymentTerms.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/PaymentTermsList", that.oDataView.PaymentTermsList);
                    }
                    resolve(aPaymentTerms);
                  } else {
                    that.oDataView.PaymentTermsList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (PaymentTerms): ", e);
                  that.oDataView.PaymentTermsList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching PaymentTerms list:", oError);
                that.oDataView.PaymentTermsList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Output Payment Terms list from GenericVH service.
         * Parameters: FPAYMENT_TERM
         * @private
         */
        _getOutputPaymentTermsList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "FPAYMENT_TERM",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aOutputPaymentTerms = oParsed.FPAYMENT_TERM || [];

                    that.oDataView.OutputPaymentTermsList = aOutputPaymentTerms.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/OutputPaymentTermsList", that.oDataView.OutputPaymentTermsList);
                    }
                    resolve(aOutputPaymentTerms);
                  } else {
                    that.oDataView.OutputPaymentTermsList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (OutputPaymentTerms): ", e);
                  that.oDataView.OutputPaymentTermsList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching OutputPaymentTerms list:", oError);
                that.oDataView.OutputPaymentTermsList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Currency list from GenericVH service.
         * @private
         */
        _getCurrencyList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSalesOrg = this.oDataView.Organization ? this.oDataView.Organization.SalesOrg : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSalesOrg) {
              GeneralFilters.push(new Filter("SALES_ORG", FilterOperator.EQ, sSalesOrg));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "CURRENCY",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aCurrency = oParsed.CURRENCY || [];

                    that.oDataView.CurrencyList = aCurrency.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    // Set default currency to TRY (Türk Lirası) if not already set
                    if (!that.oDataView.Header.Currency) {
                      that.oDataView.Header.Currency = "TRY";
                    }

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/CurrencyList", that.oDataView.CurrencyList);
                    }
                    resolve(aCurrency);
                  } else {
                    that.oDataView.CurrencyList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Currency): ", e);
                  that.oDataView.CurrencyList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Currency list:", oError);
                that.oDataView.CurrencyList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Unit list from GenericVH service.
         * @private
         * @param {string} [sProductId] - Optional Product ID filter
         */
        _getUnitList: function (sProductId) {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sDealerId) {
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }
            if (sProductId) {
              GeneralFilters.push(new Filter("PRODUCT_ID", FilterOperator.EQ, sProductId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "UNIT",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aUnit = oParsed.UNIT || [];

                    that.oDataView.UnitList = aUnit.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.refresh();
                    }
                    resolve(aUnit);
                  } else {
                    that.oDataView.UnitList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Unit): ", e);
                  that.oDataView.UnitList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching Unit list:", oError);
                that.oDataView.UnitList = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the Equipment Serial No list from GenericVH service.
         * @private
         */
        _getEquiSernrList: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sSoldToPartner = this.oDataView.Header ? this.oDataView.Header.SoldToPartner : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sSoldToPartner) {
              GeneralFilters.push(new Filter("SOLD_TO_PARTNER", FilterOperator.EQ, sSoldToPartner));
            }
            if (sDealerId) {
              GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "EQUI_SERNR",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aEquiSernr = oParsed.EQUI_SERNR || [];

                    that.oDataView.EquiSernrList = aEquiSernr;

                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/EquiSernrList", that.oDataView.EquiSernrList);
                    }
                    resolve(aEquiSernr);
                  } else {
                    that.oDataView.EquiSernrList = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (EquiSernr): ", e);
                  that.oDataView.EquiSernrList = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching EquiSernr list:", oError);
                that.oDataView.EquiSernrList = [];
                reject(oError);
              }
            });
          });
        },

        /* =========================================================== */
        /* ZYPS_TALEP_IMPLEMENTATION START                             */
        /* =========================================================== */

        /**
         * Event handler for the 'Talep' button press on the Items table.
         * Filters items where Quantity - OwnStock (Zzafld0002k1) > 0 and navigates to Y103 screen
         * with filtered items having Quantity = (Original Quantity - OwnStock).
         * @public
         */
        onTalepButtonPress: function () {
          var that = this;

          // Get current GUID and DealerId
          var sGuid = this.oDataView?.Quot?.Guid || this.oDataView?.Header?.Guid;
          // DealerId: Try Zzfld000093 (Y103 field), fallback to SoldToPartner (ZYPS field)
          var sDealerId = this.oDataView?.Header?.Zzfld000093 || this.oDataView?.Header?.SoldToPartner || "";

          if (!sGuid) {
            sap.m.MessageBox.error(this.getResourceBundle().getText("noGuidError") || "Cannot create request: Document GUID not found");
            return;
          }

          // Filter items where (Quantity - OwnStock) > 0
          var aAllItems = this.oDataView?.Items || [];
          var aFilteredItems = aAllItems.filter(function (oItem) {
            var fQuantity = parseFloat(oItem.Quantity) || 0;
            var fOwnStock = parseFloat(oItem.Zzafld0002k1) || 0;
            var fShortage = fQuantity - fOwnStock;
            return fShortage > 0;
          });

          if (aFilteredItems.length === 0) {
            sap.m.MessageBox.warning(this.getResourceBundle().getText("noItemsWithStock") || "No items with shortage to transfer");
            return;
          }

          // Map items: set Quantity = (Quantity - OwnStock) - the shortage amount
          var aMappedItems = aFilteredItems.map(function (oItem) {
            var fOriginalQuantity = parseFloat(oItem.Quantity) || 0;
            var fOwnStock = parseFloat(oItem.Zzafld0002k1) || 0;
            var fShortageQuantity = fOriginalQuantity - fOwnStock;

            return Object.assign({}, oItem, {
              Quantity: fShortageQuantity  // Set quantity to shortage amount
            });
          });

          // Store items in sessionStorage for transfer
          sessionStorage.setItem("talepItems", JSON.stringify(aMappedItems));
          sessionStorage.setItem("sourceGuid", sGuid);
          sessionStorage.setItem("dealerId", sDealerId);
          // ZYPS_TALEP_IMPLEMENTATION: Set PrevData flag and Guid
          sessionStorage.setItem("SetPrevData", "true");
          sessionStorage.setItem("PrevDocGuid", sGuid);

          // Store DealerName to populate 'Sipariş Veren' input on next screen
          var sDealerName = this.oDataView?.Header?.SoldToPartnerName || this.oDataView?.Header?.DealerName || "";
          sessionStorage.setItem("dealerName", sDealerName);

          // Show info message
          sap.m.MessageToast.show(
            (this.getResourceBundle().getText("itemsFiltered") || "Filtering {0} items")
              .replace("{0}", aFilteredItems.length)
          );

          // Navigate to Y103 screen (SP_QUOTATION_REQ) with new document creation
          // Include Organization details from current document
          var oOrg = this.oDataView?.Organization || {};

          this.getRouter().navTo("new_document", {
            query: {
              screenId: "SP_QUOTATION_REQ",
              sourceGuid: sGuid,
              DealerId: sDealerId,
              // Organization bilgileri
              SalesOrg: oOrg.SalesOrg || "",
              SalesOrgText: oOrg.SalesOrgText || "",
              SalesOffice: oOrg.SalesOffice || "",
              SalesOfficeText: oOrg.SalesOfficeText || "",
              SalesOrgResp: oOrg.SalesOrgResp || "",
              SalesOrgRespText: oOrg.SalesOrgRespText || "",
              DistributionChannel: oOrg.DisChannel || "",
              DisChannelText: oOrg.DisChannelText || "",
              Division: oOrg.Division || "",
              DivisionText: oOrg.DivisionText || ""
            }
          });
        },


        /* =========================================================== */
        /* ZYPS_TALEP_IMPLEMENTATION END                               */
        /* =========================================================== */

        /* =========================================================== */
        /* internal methods                                            */
        /* =========================================================== */

        /**
         * Binds the view to the object path and expands the aggregated line items.
         * @function
         * @param {sap.ui.base.Event} oEvent pattern match event in route 'object'
         * @private
         */
        _onObjectMatched: function (oEvent) {
          var sObjectId = oEvent.getParameter("arguments").objectId;

          // Get processType from global model (set in Component.js from URL ?type= parameter)
          var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId") || null;

          // CRITICAL FIX: Override screenId from query parameters if provided
          // This handles Talep flow where URL has both hash screenId (SP_QUOTATION) and query screenId (SP_QUOTATION_REQ)
          var oQuery = oEvent.getParameter("arguments")["?query"];
          if (oQuery && oQuery.screenId) {
            sScreenId = oQuery.screenId;
            // Update the global screenId model to ensure consistency
            this.getOwnerComponent().getModel("screenIdModel").setProperty("/screenId", sScreenId);
            console.log("ScreenId overridden from query parameter:", sScreenId);
          }

          // Set page title based on processType
          var oBundle = this.getResourceBundle();
          var sTitleKey = "quotationViewTitle_" + sScreenId;
          var sPageTitle = oBundle.getText(sTitleKey);

          // Fallback to default if specific text doesn't exist
          if (sPageTitle === sTitleKey) {
            sPageTitle = oBundle.getText("quotationViewTitle");
          }
          this.getModel("detailView").setProperty("/pageTitle", sPageTitle);

          // ZYPS_TALEP_IMPLEMENTATION: Control button visibility via view model
          var bTalepVisible = (sScreenId === "SP_QUOTATION");
          this.getModel("detailView").setProperty("/talepButtonVisible", bTalepVisible);

          // Control visibility of Y103 specific fields (Direct Delivery, Urgent Order, etc.)
          var bY103FieldsVisible = (sScreenId === "SP_QUOTATION_REQ");
          this.getModel("detailView").setProperty("/y103FieldsVisible", bY103FieldsVisible);

          this.oDataView = {};
          this.oDataView.Error = {};
          this.oDataView.Header = {};
          // Set ScreenId from URL parameter
          this.oDataView.Header.ScreenId = sScreenId;
          // ProcessType will be set from query parameters in new document flow

          this.oDataView.formButtonsVisible = {};
          this.oDataView.ContactPersonList = []; // Contact Person list from CONTACT_PERSON
          this.oDataView.SegmentList = []; // Segment list
          this.oDataView.SubsegmentList = []; // Subsegment list
          this.oDataView.SourceList = []; // Source list
          this.oDataView.PriorityList = []; // Priority list
          this.oDataView.VhDlvMethodList = []; // VH_DLV_METHOD list
          this.oDataView.ShipmentMethodList = []; // SHIPMENT_METHOD list
          this.oDataView.StatusList = []; // Status list
          this.oDataView.PaymentTermsList = []; // Payment Terms list
          this.oDataView.OutputPaymentTermsList = []; // Output Payment Terms list
          this.oDataView.CurrencyList = []; // Currency list
          this.oDataView.EquiSernrList = []; // Equipment Serial No list
          this.oDataView.DocDFlowList = []; // Document Flow list from DocDFlowSet
          this.oDataView.AttachmentsList = []; // Attachments list from SpQuotAttachmentSet
          this.oDataView.Items = []; // Items list for Kalemler tab
          this.oDataView.PartnerList = []; // Partners list for İlgili Kişiler/Organizasyonlar tab
          this.getModel("appView").setProperty("/detailBusy", true);
          sap.ui.getCore().getMessageManager().removeAllMessages();

          if (sObjectId !== undefined) {
            //Detail ekranı açılmıştır.
            this.oDataView.selectedRoute = "BelgeGuncelle";
            this.getModel("appView").setProperty(
              "/layout",
              "TwoColumnsMidExpanded"
            );

            Promise.all([
              /* this._getCountryList() */
            ])
              .then(
                function () {
                  // Tüm bağımlı veriler yüklendikten sonra detay veriyi çek
                  return this.getModel().metadataLoaded();
                }.bind(this)
              )
              .then(
                function () {
                  this._getDocumentDetail(sObjectId);
                }.bind(this)
              )
              .catch(function (error) {
                console.error("Veri yükleme sırasında hata oluştu:", error);
              });
          } else {
            //Yeni kayıt ekranı açılmıştır.
            var oViewModel = this.getModel("detailView");
            this.getModel("appView").setProperty(
              "/layout",
              "TwoColumnsMidExpanded"
            );
            this.getOwnerComponent().oListSelector.clearMasterListSelection();
            oViewModel.setProperty("/busy", false);
            oViewModel.setProperty("/editButton", false);
            oViewModel.setProperty("/saveButton", true);
            oViewModel.setProperty("/cancelButton", true);
            oViewModel.setProperty("/serverEditable", true);
            this.oDataView.selectedRoute = "BelgeOlustur";

            // Read query parameters for dealer info
            var oQuery = oEvent.getParameter("arguments")["?query"];
            if (oQuery) {
              // Set ProcessType from query parameter
              if (oQuery.ProcessType) {
                this.oDataView.Header.ProcessType = oQuery.ProcessType;
              }

              // Set ScreenId from query parameter
              if (oQuery.ScreenId) {
                this.oDataView.Header.ScreenId = oQuery.ScreenId;
              }

              if (oQuery.DealerId) {
                this.oDataView.Header.Zzfld000093 = oQuery.DealerId;
              }
              if (oQuery.DealerName) {
                this.oDataView.Header.DealerName = decodeURIComponent(oQuery.DealerName);
              }

              // Populate Organization with the selected Organization details from query parameters
              this.oDataView.Organization = {
                SalesOrg: oQuery.SalesOrg || "",
                SalesOrgText: oQuery.SalesOrgText ? decodeURIComponent(oQuery.SalesOrgText) : "",
                SalesOffice: oQuery.SalesOffice || "",
                SalesOfficeText: oQuery.SalesOfficeText ? decodeURIComponent(oQuery.SalesOfficeText) : "",
                SalesOrgResp: oQuery.SalesOrgResp || "",
                SalesOrgRespText: oQuery.SalesOrgRespText ? decodeURIComponent(oQuery.SalesOrgRespText) : "",
                DisChannel: oQuery.DistributionChannel || "",
                DisChannelText: oQuery.DisChannelText ? decodeURIComponent(oQuery.DisChannelText) : "",
                Division: oQuery.Division || "",
                DivisionText: oQuery.DivisionText ? decodeURIComponent(oQuery.DivisionText) : ""
              };
            } else {
              this.oDataView.Organization = {};
            }

            this._getRegionList("TR");
            this._getDistrictList(null, null);

            this._getCountryList();

            this.oDataView.formEditable = true;
            this.oDataView.formDealerDetailEditable = true;
            this.oDataView.formAddressEditable = true;
            this.oDataView.formOrgEditable = true;
            this.oDataView.formWarehouseEditable = true;
            this.oDataView.formScreensEditable = true;
            this.oDataView.formPositionsEditable = true;
            this.oDataView.formUserEditable = true;

            // Fetch Segment list (will get data once SoldToPartner is selected)
            this._getSegmentList();

            // Fetch Source, Priority, PaymentTerms, OutputPaymentTerms, Currency lists
            this._getSourceList();
            this._getPriorityList();
            this._getVhDlvMethodList();
            this._getShipmentMethodList();
            this._getStatusList();
            this._getPaymentTermsList();
            this._getOutputPaymentTermsList();
            this._getCurrencyList();
            this._getEquiSernrList();

            // Fetch PurchType1 (CAT Belçika / Non CAT) and PurchType2 (ABD - Diğer) lists for Items
            this._getPurchType1List();
            this._getPurchType2List();
            this._getUnitList();

            // Set default PriceDate to today
            this.oDataView.Header.PriceDate = new Date();

            //Set default Status
            this.oDataView.Header.Status = "E0001";

            // Set default dates
            var today = new Date();
            var sevenDaysLater = new Date();
            sevenDaysLater.setDate(today.getDate() + 7);

            this.oDataView.Header.ValidFromDate = new Date(today); // Today
            this.oDataView.Header.ValidToDate = sevenDaysLater; // 7 days from now
            this.oDataView.Header.Zneedbydate = new Date(today); // Today

            // Add initial empty item row so user doesn't need to click Add button
            var oInitialItem = {
              Guid: "",
              ItemNo: "1000",
              ParentItemNo: "",
              ProductId: "",
              ProductDesc: "",
              Quantity: 1,
              Unit: "",
              UnitDesc: "",
              NetPrice: 0,
              NetValue: 0,
              Currency: "",
              DiscPercent: 0,
              TaxAmount: 0,
              GrossValue: 0,
              GrossWeight: 0,
              WeightUnit: "",
              BatchId: "",
              PromoCode: "",
              ErrorFlag: false,
              PurchType1: "",
              PurchType2: "",
              FreightValue: 0,
              NetValueMan: 0
            };
            this.oDataView.Items = [oInitialItem];
            this.oDataView.PartnerList = [];

            this._bindView();
            this._getPartnerFctList();

            // Fetch SoldToPartner list and auto-select if only 1 partner exists
            var that = this;
            var sProcessType = this.oDataView.Header.ProcessType || "";
            var sDealerId = this.oDataView.Header.Zzfld000093 || "";

            // ZYPS_TALEP_IMPLEMENTATION START

            // Check sessionStorage for transferred items (Talep button flow)
            var sTalepItems = sessionStorage.getItem("talepItems");
            var sStoredSourceGuid = sessionStorage.getItem("sourceGuid");
            var sPrevDocGuid = sessionStorage.getItem("PrevDocGuid");
            var sStoredDealerId = sessionStorage.getItem("dealerId");

            // If sourceGuid is missing in URL but exists in sessionStorage, use it to enable OData fetch
            if (!oQuery) {
              oQuery = {};
            }

            if (!oQuery.sourceGuid && sStoredSourceGuid && sTalepItems) {
              console.log("Recovering sourceGuid from sessionStorage:", sStoredSourceGuid);
              oQuery.sourceGuid = sStoredSourceGuid;
              if (sStoredDealerId) {
                oQuery.DealerId = sStoredDealerId;
              }
            }

            // ZYPS_TALEP_IMPLEMENTATION END

            // Check if this is a request from ZYPS (sourceGuid exists)
            if (oQuery && oQuery.sourceGuid) {
              // Y103 flow: Copy data from source quotation and filter items
              var sSourceGuid = oQuery.sourceGuid;
              var sSelectedItems = oQuery.selectedItems || "";
              sDealerId = oQuery.DealerId || ""; // Use DealerId from query params

              // Fetch source quotation with all expanded data
              var oModel = this.getModel();
              oModel.read("/SpquotHeaderSet(Guid=guid'" + sSourceGuid + "')", {
                urlParameters: {
                  $expand: [
                    "SpQuotAppointmentSet",
                    "SpQuotAttachmentSet",
                    "SpQuotItemSet",
                    "SpQuotNoteSet",
                    "SpQuotPartnersSet",
                    "SPQuotDocflowSet",
                  ].join(","),
                },
                success: function (oSourceData) {
                  var bTalepSimulation = false;
                  // Copy header data
                  var oHeaderFields = [
                    "Description", "Segment", "SubSegment", "Source", "Priority",
                    "Pmnttrms", "FpaymentTerm", "Status", "DiscountCoin",
                    "HeadNote", "EquiSernr", "EquiModel"
                  ];

                  oHeaderFields.forEach(function (sField) {
                    if (oSourceData[sField] !== undefined) {
                      that.oDataView.Header[sField] = oSourceData[sField];
                    }
                  });

                  // Set ProcessType to Y103 (Request) or from URL
                  that.oDataView.Header.ProcessType = (sScreenId === "SP_QUOTATION_REQ") ? "Y103" : (sScreenId || "Y103");
                  // Set default Status to Open (E0001) for new Y103 requests
                  that.oDataView.Header.Status = "E0001";

                  // Resolve DealerId from URL or sessionStorage
                  if (!sDealerId) {
                    var sSessDealerId = sessionStorage.getItem("dealerId");
                    if (sSessDealerId) {
                      sDealerId = sSessDealerId;
                    }
                  }

                  // Use DealerId for SoldToPartner if provided (Only setting Zzfld000093, not SoldToPartner)
                  // Reverted SoldToPartner assignment as per user request (Step 3337)
                  if (sDealerId) {
                    that.oDataView.Header.Zzfld000093 = sDealerId;
                    // that.oDataView.Header.SoldToPartner = sDealerId; // REMOVED

                    // that.oDataView.Header.SoldToPartnerName = ... // REMOVED
                  }

                  if (sDealerId) {
                    // Ensure AG (Sipariş Veren) partner exists in the list
                    if (!that.oDataView.PartnerList) that.oDataView.PartnerList = [];

                    var bAGFound = that.oDataView.PartnerList.some(function (oPartner) {
                      return oPartner.PartnRole === "AG";
                    });

                    if (!bAGFound) {
                      that.oDataView.PartnerList.push({
                        PartnRole: "AG",
                        Partnumb: sDealerId
                      });
                    } else {
                      // Update existing AG partner
                      that.oDataView.PartnerList.forEach(function (oPartner) {
                        if (oPartner.PartnRole === "AG") {
                          oPartner.Partnumb = sDealerId;
                        }
                      });
                    }
                  }

                  // Initialize Organization from URL parameters (like generic flow does at line 1582)
                  // URL'den gelen organization bilgilerini kullan (oQuery already available via closure)
                  that.oDataView.Organization = {
                    SalesOrg: oQuery.SalesOrg || "",
                    SalesOrgText: oQuery.SalesOrgText ? decodeURIComponent(oQuery.SalesOrgText) : "",
                    SalesOffice: oQuery.SalesOffice || "",
                    SalesOfficeText: oQuery.SalesOfficeText ? decodeURIComponent(oQuery.SalesOfficeText) : "",
                    SalesOrgResp: oQuery.SalesOrgResp || "",
                    SalesOrgRespText: oQuery.SalesOrgRespText ? decodeURIComponent(oQuery.SalesOrgRespText) : "",
                    DisChannel: oQuery.DistributionChannel || "",
                    DisChannelText: oQuery.DisChannelText ? decodeURIComponent(oQuery.DisChannelText) : "",
                    Division: oQuery.Division || "",
                    DivisionText: oQuery.DivisionText ? decodeURIComponent(oQuery.DivisionText) : ""
                  };

                  // Set default dates and currency (Generic Flow Logic)
                  var today = new Date();
                  var sevenDaysLater = new Date();
                  sevenDaysLater.setDate(today.getDate() + 7);

                  that.oDataView.Header.ValidFromDate = new Date(today);
                  that.oDataView.Header.ValidToDate = sevenDaysLater;
                  that.oDataView.Header.Zneedbydate = new Date(today);
                  that.oDataView.Header.PriceDate = new Date(today);
                  // Currency will be populated by _getCurrencyList or Dealer logic, like generic flow

                  // Force update model immediately to ensure UI picks up the dates
                  var oDealerModel = that.getModel("dealerModel");
                  if (oDealerModel) {
                    oDealerModel.setProperty("/Header/ValidFromDate", that.oDataView.Header.ValidFromDate);
                    oDealerModel.setProperty("/Header/ValidToDate", that.oDataView.Header.ValidToDate);
                    oDealerModel.setProperty("/Header/Zneedbydate", that.oDataView.Header.Zneedbydate);
                    oDealerModel.setProperty("/Header/PriceDate", that.oDataView.Header.PriceDate);
                  }

                  // ITEMS LOGIC:
                  // 1. If we have Talep items in sessionStorage, USE THEM (override backend items)
                  // 2. Else use backend items (with filtering if selectedItems param exists)

                  if (sTalepItems && sStoredSourceGuid === sSourceGuid) {
                    console.log("Using transferred items from sessionStorage");
                    try {
                      that.oDataView.Items = JSON.parse(sTalepItems);

                      // Set SetPrevData to true as requested for Talep flow
                      that.oDataView.Header.SetPrevData = true;
                      if (sPrevDocGuid) {
                        that.oDataView.Header.PrevDocGuid = sPrevDocGuid;
                      }
                      bTalepSimulation = true;

                      // Clear sessionStorage after successful use
                      sessionStorage.removeItem("talepItems");
                      sessionStorage.removeItem("sourceGuid");
                      sessionStorage.removeItem("PrevDocGuid");
                      sessionStorage.removeItem("dealerId");

                      sap.m.MessageToast.show(
                        (that.getResourceBundle().getText("itemsTransferred") || "{0} item(s) transferred")
                          .replace("{0}", that.oDataView.Items.length)
                      );
                    } catch (e) {
                      console.error("Error parsing sessionStorage items, falling back to OData items", e);
                      // Fallback logic below...
                      processODataItems();
                    }
                  } else {
                    processODataItems();
                  }

                  function processODataItems() {
                    // Filter Items - if selectedItems param exists, filter; otherwise take all
                    var aSelectedGuids = sSelectedItems ? sSelectedItems.split(",") : [];
                    if (oSourceData.SpQuotItemSet && oSourceData.SpQuotItemSet.results) {
                      var aAllItems = that._normalizeItemDecimals(oSourceData.SpQuotItemSet.results);

                      if (aSelectedGuids.length > 0) {
                        that.oDataView.Items = aAllItems.filter(function (oItem) {
                          return aSelectedGuids.indexOf(oItem.Guid) > -1;
                        });
                      } else {
                        // usage: take all items if no selection is provided
                        that.oDataView.Items = aAllItems;
                      }
                    } else {
                      that.oDataView.Items = [];
                    }

                    sap.m.MessageToast.show(that.getResourceBundle().getText("itemsTransferred", [that.oDataView.Items.length]));
                  }

                  // Copy Partners - DISABLED as per user request (Step 30: "talep butonuna basinca ilgili kişiler gelmesin")
                  /*
                  if (oSourceData.SpQuotPartnersSet && oSourceData.SpQuotPartnersSet.results) {
                    that.oDataView.PartnerList = oSourceData.SpQuotPartnersSet.results;
                  }
                  */

                  // Initialize dropdown lists
                  that._getCountryList();
                  that._getCurrencyList();
                  that._getSegmentList();
                  that._getSubsegmentList();
                  that._getSourceList();
                  that._getPriorityList();
                  that._getStatusList();
                  that._getPaymentTermsList();
                  that._getOutputPaymentTermsList();
                  that._getEquiSernrList();
                  that._getPurchType1List();
                  that._getPurchType2List();
                  that._getPartnerFctList();
                  that._getUnitList();
                  that._getVhDlvMethodList();
                  that._getShipmentMethodList();

                  // SET DEALER AS SOLD-TO PARTNER (Talep Flow)
                  // In Y103, the dealer becomes our customer, so set DealerId as SoldToPartner
                  if (sDealerId) {
                    // Set DealerId directly as SoldToPartner
                    that.oDataView.Header.SoldToPartner = sDealerId;
                    that.oDataView.Header.Zzfld000093 = sDealerId;

                    // Fetch SoldToPartner details from API to get the correct name
                    that._fetchSoldToPartnerList(that.oDataView.Header.ProcessType || "Y103", sDealerId, sDealerId)
                      .then(function (aPartners) {
                        if (aPartners && aPartners.length > 0) {
                          // Find the partner or use the first one
                          var oPartner = aPartners.find(function (p) { return p.Partner === sDealerId; }) || aPartners[0];

                          // Build full name from API response
                          var sFullName = oPartner.Fullname ||
                            ((oPartner.Name1 || "") + (oPartner.Name2 ? " " + oPartner.Name2 : "")).trim() ||
                            oPartner.Partner;

                          // Set the partner name
                          that.oDataView.Header.SoldToPartnerName = sFullName;

                          // Update the model
                          var oDealerModel = that.getModel("dealerModel");
                          if (oDealerModel) {
                            oDealerModel.setProperty("/Header/SoldToPartnerName", sFullName);
                          }

                          console.log("Talep Flow: Set SoldToPartnerName from API:", sFullName);
                        }
                      })
                      .catch(function (err) {
                        console.error("Talep Flow: Error fetching SoldToPartner details", err);
                        // Fallback to sessionStorage if API fails
                        var sDealerName = sessionStorage.getItem("dealerName") || "";
                        if (sDealerName) {
                          that.oDataView.Header.SoldToPartnerName = decodeURIComponent(sDealerName);
                          var oDealerModel = that.getModel("dealerModel");
                          if (oDealerModel) {
                            oDealerModel.setProperty("/Header/SoldToPartnerName", that.oDataView.Header.SoldToPartnerName);
                          }
                        }
                      });

                    // Update the model immediately with DealerId
                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/Header/SoldToPartner", sDealerId);
                      oDealerModel.setProperty("/Header/Zzfld000093", sDealerId);
                    }

                    // Fetch dependent data for the dealer
                    that._fetchSoldToPartnerAddressList(sDealerId, that.oDataView.Header.ProcessType);
                    that._getContactPersonList(sDealerId);
                    that._getSegmentList();
                    that._getSubsegmentList();
                    that._getEquiSernrList();

                    console.log("Talep Flow: Set DealerId as SoldToPartner:", sDealerId);
                  }

                  // Bind view
                  that._bindView();

                  // CRITICAL: Force ProcessType update in model to ensure Y103 visibility logic works
                  var oDealerModel = that.getModel("dealerModel");
                  if (oDealerModel) {
                    oDealerModel.setProperty("/Header/ProcessType", "Y103");
                    console.log("Talep Flow: Forced ProcessType to Y103 in model");
                  }

                  that.getModel("appView").setProperty("/detailBusy", false);

                  // AUTO-SIMULATION DISABLED (User request - Step 4998)
                  // Talep akışında otomatik simülasyon şimdilik kapatıldı
                  /*
                  if (bTalepSimulation) {
                    sap.m.MessageToast.show("Otomatik simülasyon başlatılıyor...");
                    setTimeout(function () {
                      that._postForm(true);
                    }, 500);
                  }
                  */

                },
                error: function (oError) {
                  console.error("Error fetching source quotation:", oError);
                  sap.m.MessageBox.error("Kaynak teklif verisi yüklenirken hata oluştu.");
                  that.getModel("appView").setProperty("/detailBusy", false);
                }
              });

              return; // Exit early, don't continue with normal new document flow
            }
            // ZYPS_TALEP_IMPLEMENTATION END

            this._fetchSoldToPartnerList(sProcessType, sDealerId)
              .then(function (aPartners) {
                if (aPartners && aPartners.length === 1) {
                  // Only 1 partner - auto-select and disable input
                  var oPartner = aPartners[0];
                  var sFullName = oPartner.Fullname ||
                    ((oPartner.Name1 || "") + (oPartner.Name2 ? " " + oPartner.Name2 : "")).trim() ||
                    oPartner.Partner;

                  // Set the selected partner values
                  that.oDataView.Header.SoldToPartner = oPartner.Partner;
                  that.oDataView.Header.SoldToPartnerName = sFullName;

                  // Update the model
                  var oDealerModel = that.getModel("dealerModel");
                  if (oDealerModel) {
                    oDealerModel.setProperty("/Header/SoldToPartner", oPartner.Partner);
                    oDealerModel.setProperty("/Header/SoldToPartnerName", sFullName);
                  }

                  // Disable the input field
                  that.getModel("detailView").setProperty("/soldToPartnerInputEnabled", false);

                  // Fetch dependent data (addresses, contact persons, etc.)
                  that._fetchSoldToPartnerAddressList(oPartner.Partner, sProcessType);
                  that._getContactPersonList(oPartner.Partner);
                  that._getSegmentList();
                  that._getSubsegmentList();
                  that._getEquiSernrList();

                  console.log("Auto-selected single SoldToPartner:", oPartner.Partner);
                } else {
                  // Multiple partners or no partners - keep input enabled
                  that.getModel("detailView").setProperty("/soldToPartnerInputEnabled", true);
                }
              })
              .catch(function (error) {
                console.error("Error fetching SoldToPartner list for auto-selection:", error);
                that.getModel("detailView").setProperty("/soldToPartnerInputEnabled", true);
              });

            this.getModel("appView").setProperty("/detailBusy", false);
          }
        },

        onNavBack: function () {
          this.getRouter().navTo("list", {}, true);
        },

        /**
         * Binds the view to the object path. Makes sure that detail view displays
         * a busy indicator while data for the corresponding element binding is loaded.
         * @function
         * @param {string} sObjectPath path to the object to be bound to the view.
         * @private
         */
        _getDocumentDetail: function (objectId) {
          var oDataModel = this.getOwnerComponent().getModel();
          var that = this;

          // Reset lists to prevent stale data
          this.oDataView.SegmentList = [];
          this.oDataView.SubsegmentList = [];
          this.oDataView.SourceList = [];
          this.oDataView.PriorityList = [];
          this.oDataView.VhDlvMethodList = [];
          this.oDataView.ShipmentMethodList = [];
          this.oDataView.StatusList = [];
          this.oDataView.PaymentTermsList = [];
          this.oDataView.OutputPaymentTermsList = [];
          this.oDataView.CurrencyList = [];

          var oDealerModel = this.getModel("dealerModel");
          if (oDealerModel) {
            oDealerModel.setProperty("/SegmentList", []);
            oDealerModel.setProperty("/SubsegmentList", []);
            oDealerModel.setProperty("/SourceList", []);
            oDealerModel.setProperty("/PriorityList", []);
            oDealerModel.setProperty("/VhDlvMethodList", []);
            oDealerModel.setProperty("/ShipmentMethodList", []);
            oDealerModel.setProperty("/StatusList", []);
            oDealerModel.setProperty("/PaymentTermsList", []);
            oDealerModel.setProperty("/OutputPaymentTermsList", []);
            oDealerModel.setProperty("/CurrencyList", []);
          }

          this.oDataView.formEditable = false;
          this.oDataView.formDealerDetailEditable = false;
          this.oDataView.formAddressEditable = false;
          this.oDataView.formOrgEditable = false;
          this.oDataView.formWarehouseEditable = false;
          this.oDataView.formScreensEditable = false;
          this.oDataView.formPositionsEditable = false;
          this.oDataView.formUserEditable = false;

          this.getModel("appView").setProperty("/detailBusy", true);
          oDataModel.read("/SpquotHeaderSet(Guid=guid'" + objectId + "')", {
            urlParameters: {
              $expand: [
                "SpQuotAppointmentSet",
                "SpQuotAttachmentSet",
                "SpQuotItemSet",
                "SpQuotNoteSet",
                "SpQuotPartnersSet",
                "SPQuotDocflowSet",
              ].join(","),
            },
            success: function (oData) {
              var sObjectPath = that.getModel().createKey("SpquotHeaderSet", {
                Guid: objectId,
              });
              that.oDataView.sPath = "/" + sObjectPath;
              that
                .getOwnerComponent()
                .oListSelector.selectAListItem(that.oDataView.sPath);

              var serverEditable = oData.IsEditable;

              that.getModel("detailView").setProperty("/editButton", true);
              that.getModel("detailView").setProperty("/saveButton", false);
              that.getModel("detailView").setProperty("/cancelButton", false);

              //Server tarafından kapanmış ise eziyoruz yukarıdaki edit butonunu
              if (serverEditable == false) {
                //Serverdan editable kapalı gelirse
                that
                  .getModel("detailView")
                  .setProperty("/serverEditable", false);
                that.getModel("detailView").setProperty("/editButton", false);
              } else {
                //Serverdan editable açık gelirse ya da hiç server'a gitmemiş isek
                that
                  .getModel("detailView")
                  .setProperty("/serverEditable", true);
              }
              // Store the ProcessType and ScreenId before overwriting Header
              var sCurrentProcessType = that.oDataView.Header.ProcessType;
              var sCurrentScreenId = that.oDataView.Header.ScreenId;
              that.oDataView.Header = oData;

              // Preserve ProcessType from navigation if server doesn't provide one
              if (!that.oDataView.Header.ProcessType && sCurrentProcessType) {
                that.oDataView.Header.ProcessType = sCurrentProcessType;
              }
              // Also check for alternate ProcessType property names (Case insensitive fallback)
              if (!that.oDataView.Header.ProcessType) {
                that.oDataView.Header.ProcessType = oData.ProcessType || oData.ZzprocessType || oData.Processtype || oData.PROCESS_TYPE || "";
              }

              // Populate Organization object from Header data ensuring GenericVH filters work
              // Using multiple possible property names (CamelCase, Uppercase, Technical) to be absolutely safe
              // User Request: Use RAW values (e.g. "O 50000672") as backend expects them (Step 2380)
              // FIX: If Text is empty, show Key (Step 2448 "Organizasyon doldurmuyor")
              that.oDataView.Organization = {
                SalesOrg: oData.SalesOrg || oData.Vkorg || oData.SALES_ORG || oData.VKORG || "",
                SalesOrgText: oData.SalesOrgText || oData.SALES_ORG_TEXT || oData.SalesOrg || oData.Vkorg || oData.SALES_ORG || oData.VKORG || "",
                SalesOffice: oData.SalesOffice || oData.Vkbur || oData.SALES_OFFICE || oData.VKBUR || "",
                SalesOfficeText: oData.SalesOfficeText || oData.SALES_OFFICE_TEXT || oData.SalesOffice || oData.Vkbur || oData.SALES_OFFICE || oData.VKBUR || "",
                SalesOrgResp: oData.SalesOrgResp || oData.SALES_ORG_RESP || "",
                SalesOrgRespText: oData.SalesOrgRespText || oData.SALES_ORG_RESP_TEXT || oData.SalesOrgResp || oData.SALES_ORG_RESP || "",
                DisChannel: oData.DisChannel || oData.DistributionChannel || oData.Vtweg || oData.DIS_CHANNEL || oData.VTWEG || "",
                DisChannelText: oData.DisChannelText || oData.DIS_CHANNEL_TEXT || oData.DisChannel || oData.DistributionChannel || oData.Vtweg || oData.DIS_CHANNEL || oData.VTWEG || "",
                Division: oData.Division || oData.Spart || oData.DIVISION || oData.SPART || "",
                DivisionText: oData.DivisionText || oData.DIVISION_TEXT || oData.Division || oData.Spart || oData.DIVISION || oData.SPART || ""
              };



              // Normalize ConpPartner to 10 characters with leading zeros for ComboBox matching
              if (that.oDataView.Header.ConpPartner) {
                that.oDataView.Header.ConpPartner = that.oDataView.Header.ConpPartner.toString().padStart(10, '0');
              }

              // Preserve ProcessType from navigation if server doesn't provide one
              if (!that.oDataView.Header.ProcessType && sCurrentProcessType) {
                that.oDataView.Header.ProcessType = sCurrentProcessType;
              }

              // Preserve ScreenId from navigation if server doesn't provide one
              if (!that.oDataView.Header.ScreenId && sCurrentScreenId) {
                that.oDataView.Header.ScreenId = sCurrentScreenId;
              }
              // Populate Items from SpQuotItemSet
              if (
                oData.SpQuotItemSet &&
                oData.SpQuotItemSet.results &&
                oData.SpQuotItemSet.results.length > 0
              ) {
                // ZYPS_TALEP_IMPLEMENTATION START
                var aAllItems = that._normalizeItemDecimals(oData.SpQuotItemSet.results);

                // Check for selectedItems query param
                // We need to parse the hash again since oEvent is not available here directly
                // But we can check if we stored it in the model or retrieve it from hash
                var sHash = window.location.hash;
                var aMatches = sHash.match(/selectedItems=([^&]*)/);

                if (aMatches && aMatches[1]) {
                  try {
                    var sSelectedItems = decodeURIComponent(aMatches[1]);
                    var aSelectedGuids = sSelectedItems.split(",");

                    if (aSelectedGuids.length > 0) {
                      that.oDataView.Items = aAllItems.filter(function (oItem) {
                        return aSelectedGuids.indexOf(oItem.Guid) > -1;
                      });
                      sap.m.MessageToast.show(that.oDataView.Items.length + " kalem talep için aktarıldı.");
                    } else {
                      that.oDataView.Items = aAllItems;
                    }
                  } catch (e) {
                    console.error("Error parsing selectedItems:", e);
                    that.oDataView.Items = aAllItems;
                  }
                } else {
                  that.oDataView.Items = aAllItems;
                }
                // ZYPS_TALEP_IMPLEMENTATION END
              } else {
                that.oDataView.Items = [];
              }

              // Populate PartnerList from SpquotPartnersSet
              if (
                oData.SpQuotPartnersSet &&
                oData.SpQuotPartnersSet.results &&
                oData.SpQuotPartnersSet.results.length > 0
              ) {
                that.oDataView.PartnerList = oData.SpQuotPartnersSet.results;
              } else {
                that.oDataView.PartnerList = [];
              }

              // Populate DocDFlowList from DocDFlowSet
              if (
                oData.DocDFlowSet &&
                oData.DocDFlowSet.results &&
                oData.DocDFlowSet.results.length > 0
              ) {
                that.oDataView.DocDFlowList = oData.DocDFlowSet.results;
              } else {
                that.oDataView.DocDFlowList = [];
              }

              // Populate AttachmentsList from SpQuotAttachmentSet
              if (
                oData.SpQuotAttachmentSet &&
                oData.SpQuotAttachmentSet.results &&
                oData.SpQuotAttachmentSet.results.length > 0
              ) {
                that.oDataView.AttachmentsList = oData.SpQuotAttachmentSet.results;
              } else {
                that.oDataView.AttachmentsList = [];
              }

              that._getCountryList();
              that._getCurrencyList();

              //Editable alanlarımızı ayarlıyoruz.
              var editableFields = [];
              if (oData.EditableFields) {
                try {
                  editableFields = JSON.parse(oData.EditableFields);
                } catch (e) {
                  console.error("EditableFields JSON parse error:", e);
                  editableFields = [];
                }
              }
              // ZYPS_TALEP_IMPLEMENTATION: Y103 için Segment ve SubSegment alanlarını editable yap
              if (oData.ProcessType === "Y103") {
                if (editableFields.indexOf("SEGMENT") === -1) {
                  editableFields.push("SEGMENT");
                }
                if (editableFields.indexOf("SUBSEGMENT") === -1) {
                  editableFields.push("SUBSEGMENT");
                }
              }
              that.oDataView.EditableFields = editableFields;



              // Fetch SoldToPartner details (name) and Address list from GenericVH if SoldToPartner is available
              var aSoldToPartnerPromise = [];
              if (that.oDataView.Header.SoldToPartner) {
                var sProcessTypeForVH = that.oDataView.Header.ProcessType || that.oDataView.Header.ScreenId || "";
                var sSoldToForVH = that.oDataView.Header.SoldToPartner;
                // Pad SoldToPartner to 10 digits if it's a number
                if (sSoldToForVH && !isNaN(sSoldToForVH)) {
                  sSoldToForVH = sSoldToForVH.toString().padStart(10, '0');
                }

                aSoldToPartnerPromise.push(
                  that._fetchSoldToPartnerList(sProcessTypeForVH, sDealerId, sSoldToForVH)
                    .then(function (aPartners) {
                      // Check if only 1 partner exists - disable input
                      if (aPartners && aPartners.length === 1) {
                        that.getModel("detailView").setProperty("/soldToPartnerInputEnabled", false);
                      } else {
                        that.getModel("detailView").setProperty("/soldToPartnerInputEnabled", true);
                      }

                      // Find the matching partner and set the name
                      var oPartner = aPartners.find(function (item) {
                        if (!item || !item.Partner) return false;
                        var sP1 = item.Partner.toString().replace(/^0+/, '');
                        var sP2 = sSoldToForVH.toString().replace(/^0+/, '');
                        return sP1 === sP2;
                      });

                      if (oPartner) {
                        console.log("Partner found:", oPartner);
                        var sFullName = oPartner.Fullname ||
                          ((oPartner.Name1 || "") + (oPartner.Name2 ? " " + oPartner.Name2 : "")).trim() ||
                          sSoldToPartner;
                        that.oDataView.Header.SoldToPartnerName = sFullName;
                        that.getModel("dealerModel").setProperty("/Header/SoldToPartnerName", sFullName);
                      } else {
                        console.log("Partner not found, using partner number as fallback");
                        // Fallback to partner number
                        that.oDataView.Header.SoldToPartnerName = sSoldToPartner;
                        that.getModel("dealerModel").setProperty("/Header/SoldToPartnerName", sSoldToPartner);
                      }
                    })
                    .catch(function (error) {
                      console.error("Error fetching SoldToPartner list:", error);
                      that.oDataView.Header.SoldToPartnerName = that.oDataView.Header.SoldToPartner;
                      that.getModel("dealerModel").setProperty("/Header/SoldToPartnerName", that.oDataView.Header.SoldToPartner);
                      that.getModel("detailView").setProperty("/soldToPartnerInputEnabled", true);
                    })
                );

                // Fetch SoldToPartner Address list
                that._fetchSoldToPartnerAddressList(that.oDataView.Header.SoldToPartner, sProcessType);
              }

              // Fetch Dealer Name from GenericVH if Dealer ID is available
              var aDealerNamePromise = [];
              if (that.oDataView.Header.Zzfld000093) {
                var sDealerId = that.oDataView.Header.Zzfld000093;
                var sProcessType = that.oDataView.Header.ProcessType || "";

                aDealerNamePromise.push(
                  that._fetchDealerName(sProcessType, sDealerId)
                    .then(function (sDealerName) {
                      that.oDataView.Header.DealerName = sDealerName;
                      that.getModel("dealerModel").setProperty("/Header/DealerName", sDealerName);
                      console.log("Dealer name set:", sDealerName);
                    })
                    .catch(function (error) {
                      console.error("Error fetching dealer name:", error);
                      that.oDataView.Header.DealerName = "";
                    })
                );
              }

              // Fetch Contact Person list if SoldToPartner is available
              var aContactPersonPromise = [];
              if (that.oDataView.Header.SoldToPartner) {
                aContactPersonPromise.push(that._getContactPersonList(that.oDataView.Header.SoldToPartner));
              }


              // Bind view first so the form is visible while dropdowns load
              that._bindView();
              that._getPartnerFctList();

              // User Request: Fetch Organization Descriptions via GenericVH (ORGMAN)
              // because SpquotHeaderSet often returns them empty (Step 2500)
              that._fetchOrgList(that.oDataView.Header.ProcessType, that.oDataView.Header.Zzfld000093, that.oDataView.Header.ScreenId)
                .then(function (aOrgs) {
                  if (aOrgs && aOrgs.length > 0) {
                    // Find match based on SalesOrg (Key)
                    var sCurrentSalesOrg = that.oDataView.Organization.SalesOrg || "";
                    var sCleanSalesOrg = sCurrentSalesOrg.replace(/^O\s+/i, "").trim();

                    var oFound = aOrgs.find(function (o) {
                      var sOrgKey = o.SalesOrg || o.sales_org || o.SALES_ORG || "";
                      return sOrgKey === sCurrentSalesOrg ||
                        sOrgKey === sCleanSalesOrg ||
                        ("O " + sOrgKey) === sCurrentSalesOrg;
                    });

                    if (oFound) {
                      var oOrg = that.oDataView.Organization;

                      // Explicit mapping based on User provided structure (Step 2631)
                      // Keys seen in image: SALES_ORG, SALES_ORG_TEXT, DIS_CHANNEL_TEXT, etc.
                      oOrg.SalesOrgText = oFound.SALES_ORG_TEXT || oFound.SalesOrgText || oOrg.SalesOrgText;
                      oOrg.SalesOfficeText = oFound.SALES_OFFICE_TEXT || oFound.SalesOfficeText || oOrg.SalesOfficeText;
                      oOrg.SalesOrgRespText = oFound.SALES_ORG_RESP_TEXT || oFound.SalesOrgRespText || oOrg.SalesOrgRespText;
                      oOrg.DisChannelText = oFound.DIS_CHANNEL_TEXT || oFound.DisChannelText || oOrg.DisChannelText;
                      oOrg.DivisionText = oFound.DIVISION_TEXT || oFound.DivisionText || oOrg.DivisionText;

                      // Refresh model to update texts on screen
                      if (that.getModel("dealerModel")) {
                        that.getModel("dealerModel").refresh();
                      }
                    } else {
                      // No action needed if not found
                    }
                  } else {
                    // No action needed if empty
                  }
                })
                .catch(function (err) {
                  console.error("Failed to fetch Org Text details", err);
                });

              // Fetch all dropdown lists in parallel and wait for all to complete
              var aDropdownPromises = [
                that._getSegmentList().then(function () {
                  // Fetch Subsegment list after Segment list is loaded if there's a selected segment
                  if (that.oDataView.Header.Segment) {
                    return that._getSubsegmentList();
                  }
                  return Promise.resolve();
                }),
                that._getSourceList(),
                that._getPriorityList(),
                that._getVhDlvMethodList(),
                that._getShipmentMethodList(),
                that._getStatusList(),
                that._getPaymentTermsList(),
                that._getOutputPaymentTermsList(),
                that._getEquiSernrList(),
                that._getPurchType1List(),
                that._getPurchType2List(),
                that._getUnitList()
              ].concat(aContactPersonPromise).concat(aSoldToPartnerPromise).concat(aDealerNamePromise);

              // Wait for all dropdown data to load before hiding loading indicator
              Promise.all(aDropdownPromises).then(function () {
                that.getModel("appView").setProperty("/detailBusy", false);
              }).catch(function (error) {
                console.error("Error loading dropdown data:", error);
                that.getModel("appView").setProperty("/detailBusy", false);
              });
            },
            error: function (oError) {
              var message = "Belge detayları alınamadı.";

              try {
                var sResponseText = oError.responseText || "";

                // Önce JSON olarak parse etmeyi dene
                if (sResponseText.trim().startsWith("{")) {
                  var jsonObj = JSON.parse(sResponseText);
                  if (jsonObj.error && jsonObj.error.message && jsonObj.error.message.value) {
                    message = jsonObj.error.message.value;
                  }
                }
                // XML formatında ise XML olarak parse et
                else if (sResponseText.trim().startsWith("<?xml") || sResponseText.trim().startsWith("<error")) {
                  var oParser = new DOMParser();
                  var oXmlDoc = oParser.parseFromString(sResponseText, "text/xml");
                  var oMessageNode = oXmlDoc.getElementsByTagName("message")[0];
                  if (oMessageNode && oMessageNode.textContent) {
                    message = oMessageNode.textContent;
                  }
                }
              } catch (e) {
                console.error("Error parsing error response:", e);
              }

              MessageBox.error(message, {
                onClose: function () {
                  that.getRouter().getTargets().display("detailObjectNotFound");
                  that
                    .getOwnerComponent()
                    .oListSelector.clearMasterListSelection();
                  return;
                },
              });
            },
          });
        },

        _getSimulateDocumentDetail: function (oData) {
          this._simulateBindingView(oData);
          //TEST
        },

        _simulateBindingView: function (oData) {
          var that = this;
          that.oDataView.Header = oData;
          var dateFormat = DateFormat.getDateInstance({
            pattern: "yyyy-MM-ddTHH:mm:ss",
          });

          var oAddresses = that.oDataView.Header.Addresses;
          // Eğer results yoksa boş dizi olarak alıyoruz, böylece her zaman .length kullanabiliriz
          var aResults =
            oAddresses && Array.isArray(oAddresses.results)
              ? oAddresses.results
              : [];

          // Sonra tek satır içinde güvenle length kontrolü
          if (aResults.length > 0) {
            that._getRegionList(aResults[0].Zzcountry);
            that._getDistrictList(aResults[0].Zzregion);
          }

          /* if (
            oData.Addresses &&
            oData.Addresses.results &&
            oData.Addresses.results.length > 0
          ) {
            that.oDataView.Address = oData.Addresses.results[0];
          } else {
            that.oDataView.Address = {}; // boş değer veriyoruz ki binding bozmasın
          } */

          if (
            oData.Organisations &&
            oData.Organisations.results &&
            oData.Organisations.results.length > 0
          ) {
            that.oDataView.OrgList = oData.Organisations.results;
          } else {
            that.oDataView.OrgList = []; // boş değer veriyoruz ki binding bozmasın
          }

          if (
            oData.Warehouses &&
            oData.Warehouses.results &&
            oData.Warehouses.results.length > 0
          ) {
            that.oDataView.WarehouseList = oData.Warehouses.results;
          } else {
            that.oDataView.WarehouseList = []; // boş değer veriyoruz ki binding bozmasın
          }

          if (
            oData.Users &&
            oData.Users.results &&
            oData.Users.results.length > 0
          ) {
            that.oDataView.UserList = oData.Users.results;
          } else {
            that.oDataView.UserList = []; // boş değer veriyoruz ki binding bozmasın
          }

          if (
            oData.Positions &&
            oData.Positions.results &&
            oData.Positions.results.length > 0
          ) {
            that.oDataView.PositionList = oData.Positions.results;
          } else {
            that.oDataView.PositionList = []; // boş değer veriyoruz ki binding bozmasın
          }

          if (
            oData.Screens &&
            oData.Screens.results &&
            oData.Screens.results.length > 0
          ) {
            that.oDataView.ScreenList = oData.Screens.results;
          } else {
            that.oDataView.ScreenList = []; // boş değer veriyoruz ki binding bozmasın
          }

          if (
            oData.Addresses &&
            oData.Addresses.results &&
            oData.Addresses.results.length > 0
          ) {
            that.oDataView.AddressList = oData.Addresses.results;
          } else {
            that.oDataView.AddressList = []; // boş değer veriyoruz ki binding bozmasın
          }

          //Verileri düzenliyoruz.
          var list = that.oDataView.PositionList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.PositionList = list;

          var list = that.oDataView.ScreenList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.ScreenList = list;

          var list = that.oDataView.AddressList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.AddressList = list;

          var list = that.oDataView.OrgList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.OrgList = list;

          var list = that.oDataView.WarehouseList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.WarehouseList = list;

          var list = that.oDataView.UserList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.UserList = list;

          var list = that.oDataView.ScreenList;
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.ScreenList = list;

          var dealer = that.oDataView.Header;

          var list = [that.oDataView.Header];
          list.forEach(function (pos) {
            normalizeBooleans(pos);
          });
          that.oDataView.Header = list[0];

          var dealer = that.oDataView.Header;

          var raw = dealer.ZzvalSdate;

          if (raw instanceof Date) {
            // 1) Eğer gerçek bir Date objesi gelmişse, birşey yapma
            dealer.ZzvalSdate = raw;
          } else if (typeof raw === "string") {
            // 2) Eğer string gelmişse, hiçbir şey yapma (olduğu gibi bırak)
            dealer.ZzvalSdate = new Date(raw);
          } else {
            // 3) null, undefined veya başka bir tip gelmişse null ata
            dealer.ZzvalSdate = null;
          }

          var raw = dealer.ZzvalEdate;

          if (raw instanceof Date) {
            // 1) Eğer gerçek bir Date objesi gelmişse, birşey yapma
            dealer.ZzvalEdate = raw;
          } else if (typeof raw === "string") {
            // 2) Eğer string gelmişse, hiçbir şey yapma (olduğu gibi bırak)
            dealer.ZzvalEdate = new Date(raw);
          } else {
            // 3) null, undefined veya başka bir tip gelmişse null ata
            dealer.ZzvalEdate = null;
          }

          function normalizeBooleans(obj) {
            Object.keys(obj).forEach(function (key) {
              var val = obj[key];
              if (typeof val === "string") {
                var low = val.toLowerCase();
                if (low === "true") {
                  obj[key] = true;
                } else if (low === "false") {
                  obj[key] = false;
                }
              }
            });
            return obj;
          }

          that.oDataView.Positions = this.oDataView.PositionList;
          that.oDataView.Positions.forEach(function (item) {
            // 2. Her bir item içinden ZzcreTime ve ZzchgTime sil
            delete item.ZzcreTime;
            delete item.ZzchgTime;
          });

          that.oDataView.Screens = this.oDataView.ScreenList;
          that.oDataView.Screens.forEach(function (item) {
            // 2. Her bir item içinden ZzcreTime ve ZzchgTime sil
            delete item.ZzcreTime;
            delete item.ZzchgTime;
          });

          that.oDataView.Addresses = this.oDataView.AddressList;
          that.oDataView.Addresses.forEach(function (item) {
            // 2. Her bir item içinden ZzcreTime ve ZzchgTime sil
            delete item.ZzcreTime;
            delete item.ZzchgTime;
          });

          that._getCountryList();

          //Editable alanlarımızı ayarlıyoruz.
          var editableFields = [];
          if (oData.EditableFields) {
            try {
              editableFields = JSON.parse(oData.EditableFields);
            } catch (e) {
              console.error("EditableFields JSON parse error:", e);
              editableFields = [];
            }
          }
          //Simulate edildikten sonra prefix değiştirilemez.
          editableFields = editableFields.filter(function (f) {
            return f !== "ZZPREFIX";
          });
          // ZYPS_TALEP_IMPLEMENTATION: Y103 için Segment ve SubSegment alanlarını editable yap
          if (
            oData.ProcessType === "Y103" ||
            oData.ProcessType === "ZYPS" ||
            oData.ProcessType === "Y203"
          ) {
            if (!editableFields.includes("SEGMENT")) editableFields.push("SEGMENT");
            if (!editableFields.includes("SUBSEGMENT"))
              editableFields.push("SUBSEGMENT");
            // Y103 Field Enablement
            if (!editableFields.includes("DESCRIPTION"))
              editableFields.push("DESCRIPTION");
            if (!editableFields.includes("SOLD_TO_PARTY_ADDR"))
              editableFields.push("SOLD_TO_PARTY_ADDR");
            if (!editableFields.includes("CONTACT_PERSON"))
              editableFields.push("CONTACT_PERSON");
            if (!editableFields.includes("SOURCE")) editableFields.push("SOURCE");
            if (!editableFields.includes("PRIORITY")) editableFields.push("PRIORITY");
            if (!editableFields.includes("PMNTTRMS")) editableFields.push("PMNTTRMS");
            if (!editableFields.includes("FPAYMENT_TERM"))
              editableFields.push("FPAYMENT_TERM");
          }
          that.oDataView.EditableFields = editableFields;

          that._bindView();
        },

        _bindView: function (sObjectPath) {
          // Set busy indicator during view binding
          var oView = this.getView();

          var oModel = oView.getModel("dealerModel");
          if (!oModel) {
            oModel = new JSONModel();
            oModel.setSizeLimit(1000);
            oView.setModel(oModel, "dealerModel");
          } else {
            // Ensure size limit is set
            oModel.setSizeLimit(1000);
          }

          oModel.setData(this.oDataView);

          // Create optionsModel for dropdown options in Items table
          var oOptionsModel = oView.getModel("optionsModel");
          if (!oOptionsModel) {
            oOptionsModel = new JSONModel({
              PurchType1List: this.oPurchType1List || [],
              PurchType2List: this.oPurchType2List || [],
              ProductSuggest: [],
              PartnerFctList: [],
              // Bupa search help dialog state
              Bupa: {},
              Partners: [],
              dialogBusy: false
            });
            oOptionsModel.setSizeLimit(1000);
            oView.setModel(oOptionsModel, "optionsModel");
          } else {
            oOptionsModel.setProperty("/PurchType1List", this.oPurchType1List || []);
            oOptionsModel.setProperty("/PurchType2List", this.oPurchType2List || []);
            // keep PartnerFctList/Bupa state as-is; just ensure properties exist
            if (oOptionsModel.getProperty("/PartnerFctList") === undefined) {
              oOptionsModel.setProperty("/PartnerFctList", []);
            }
            if (oOptionsModel.getProperty("/Bupa") === undefined) {
              oOptionsModel.setProperty("/Bupa", {});
            }
            if (oOptionsModel.getProperty("/Partners") === undefined) {
              oOptionsModel.setProperty("/Partners", []);
            }
            if (oOptionsModel.getProperty("/dialogBusy") === undefined) {
              oOptionsModel.setProperty("/dialogBusy", false);
            }
          }
          //this.getModel("appView").setProperty("/detailBusy", false);
        },

        _postForm: function (simulate) {
          var oDataModel = this.getOwnerComponent().getModel();
          var that = this;

          // Build the deep entity payload
          var oPayload = this._buildCreatePayload({ isSimulate: simulate === true });

          console.log("Create Deep Entity Payload:", oPayload);

          // Disable batch to avoid Gateway "Content referencing" error on deep insert
          oDataModel.setUseBatch(false);

          //oPayload.SpQuotItemSet = [];

          /* delete oPayload.PostingDate;
           */

          return new Promise(function (resolve, reject) {
            BusyIndicator.show();
            oDataModel.create("/SpquotHeaderSet", oPayload, {
              success: function (oData, oResponse) {
                oDataModel.setUseBatch(true); // Restore batch mode
                BusyIndicator.hide();

                resolve({
                  success: true,
                  data: oData,
                });

                if (!simulate) {
                  // Normal create: getDocDetail ile verileri çek
                  // Belge numarasını mesajda göster
                  var sDocNumber = oData.ObjectId || "";
                  var sSuccessMessage = that._getBundle().getText("quotationCreatedSuccess", [sDocNumber]);

                  MessageBox.success(
                    sSuccessMessage,
                    {
                      onClose: function (oEvent) {
                        // Yeni oluşturulan belgeye yönlendir
                        // navTo otomatik olarak _onObjectMatched'i tetikleyecek ve belge detayını çekecek
                        // NOT: _getDocumentDetail fonksiyonu Guid ile OData çağrısı yaptığı için Guid kullanılmalı
                        that.getRouter().navTo(
                          "object",
                          {
                            objectId: oData.Guid,
                          },
                          true
                        );
                      },
                    }
                  );
                } else {
                  // Simülasyon: Dönen verilerle formu güncelle
                  that._populateFormFromSimulate(oData);
                }
              },
              error: function (oError) {
                oDataModel.setUseBatch(true); // Restore batch mode
                BusyIndicator.hide();
                that._dateEdit();

                // Handle error with detailed parsing and display
                that._handleCreateError(oError);

                reject({ success: false });
              },
            });
          });
        },

        _postFormUpdate: function (simulate) {
          var oDataModel = this.getOwnerComponent().getModel();
          var that = this;
          var sGuid = this.oDataView.Header.Guid; // _getDocumentDetail Guid ile çalışıyor
          var sObjectId = this.oDataView.Header.ObjectId; // Belge numarası için saklayalım

          // Build the update payload
          var oPayload = this._buildUpdatePayload({ isSimulate: simulate === true });

          console.log("Update Deep Entity Payload:", oPayload);

          BusyIndicator.show();

          // Disable batch to avoid Gateway "Content referencing" error on deep insert
          oDataModel.setUseBatch(false);

          // Use create for deep entity update (SAP OData deep entity pattern)
          oDataModel.create("/SpquotHeaderSet", oPayload, {
            success: function (oData, oResponse) {
              oDataModel.setUseBatch(true); // Restore batch mode
              BusyIndicator.hide();

              if (!simulate) {
                // Normal güncelleme: getDocDetail ile verileri çek
                var sSuccessMessage = that._getBundle().getText("updateSuccess", [sObjectId]);
                MessageBox.success(
                  sSuccessMessage,
                  {
                    onClose: function (oEvent) {
                      that._getDocumentDetail(sGuid);
                    },
                  }
                );
              } else {
                // Simülasyon: Dönen verilerle formu güncelle
                that._populateFormFromSimulate(oData);
              }
            },
            error: function (oError) {
              oDataModel.setUseBatch(true); // Restore batch mode
              BusyIndicator.hide();
              that._dateEdit();

              // Handle error with detailed parsing and display
              that._handleCreateError(oError);
            }
          });
        },

        _populateFormFromSimulate: function (oData) {
          var that = this;

          // Header güncelle
          this.oDataView.Header = oData;

          // Items güncelle (SpQuotItemSet varsa)
          if (oData.SpQuotItemSet && oData.SpQuotItemSet.results) {
            // ZYPS_TALEP_IMPLEMENTATION START
            var aAllItems = that._normalizeItemDecimals(oData.SpQuotItemSet.results);
            this.oDataView.Items = aAllItems;
            // ZYPS_TALEP_IMPLEMENTATION END
          } else {
            this.oDataView.Items = [];
          }

          // Ekranı yenile
          this._bindView();

          // Mesajları göster
          if (oData.SpQuotNoteSet && oData.SpQuotNoteSet.results) {
            var messages = oData.SpQuotNoteSet.results;
            // Mesajları popover'a ekle veya göster
          }

          sap.m.MessageToast.show(this._getBundle().getText("simulationSuccess") || "Simülasyon başarıyla tamamlandı.");
        },

        /**
         * Builds the payload for createDeepEntity
         * Maps form data to Header entity with SpQuotItemSet navigation property
         * @param {Object} params - Parameters object with isSimulate flag
         * @returns {Object} The payload object for OData create
         * @private
         */
        _buildCreatePayload: function (params) {
          var oHeader = this.oDataView.Header;
          var oOrganization = this.oDataView.Organization || {};
          var aItems = this.oDataView.Items || [];
          var aPartners = this.oDataView.PartnerList || [];
          var that = this;

          // Build Header payload - map form fields to entity properties
          // Only include fields that exist in OData metadata
          var oPayload = {
            // Key/Control fields
            // Key/Control fields
            ProcessType: (oHeader.ProcessType === "SP_QUOTATION") ? "Y103" : (oHeader.ProcessType || ""),
            IsSimulate: params.isSimulate || false,
            SetPrevData: oHeader.SetPrevData || false,
            PrevDocGuid: oHeader.PrevDocGuid || "",

            // Dealer/Customer fields
            Zzfld000093: oHeader.Zzfld000093 || "", // Dealer ID (Bayi Kodu)
            SoldToPartner: oHeader.SoldToPartner || "",
            SoldToAddrNr: oHeader.SoldToAddrNr || "",
            ConpPartner: oHeader.ConpPartner || "",
            ConpAddrNr: oHeader.ConpAddrNr || "",

            // Organization fields
            SalesOrg: oOrganization.SalesOrg || "",
            SalesOffice: oOrganization.SalesOffice || "",
            SalesOrgResp: oOrganization.SalesOrgResp || "",
            DisChannel: oOrganization.DisChannel || "",
            Division: oOrganization.Division || "",

            // Date fields
            PriceDate: this._formatDateForOData(oHeader.PriceDate) || null,
            PostingDate: this._formatDateForOData(oHeader.PostingDate) || null,
            ValidFromDate: this._formatDateForOData(oHeader.ValidFromDate) || null,
            ValidToDate: this._formatDateForOData(oHeader.ValidToDate) || null,
            Zneedbydate: this._formatDateForOData(oHeader.Zneedbydate) || null,

            // Currency fields
            Currency: oHeader.Currency || "",

            // Other header fields
            Description: oHeader.Description || "",
            Status: oHeader.Status || "",
            NetValue: this._parseNumberForOData(oHeader.NetValue),
            TaxAmount: this._parseNumberForOData(oHeader.TaxAmount),
            GrossValue: this._parseNumberForOData(oHeader.GrossValue),
            // ExchgRate removed - display-only field, not in OData entity
            DiscountCoin: this._parseIntegerForOData(oHeader.DiscountCoin)
          };

          // Copy any additional header fields that exist
          this._copyAdditionalHeaderFields(oHeader, oPayload);

          // Add SpQuotItemSet as deep entity (navigation property) - Items
          if (aItems && aItems.length > 0) {
            oPayload.SpQuotItemSet = aItems.map(function (oItem) {
              return that._cleanItemForPayload(oItem);
            });
          }

          // Add SpQuotPartnersSet as deep entity (navigation property) - Partners
          if (aPartners && aPartners.length > 0) {
            var aCleanPartners = aPartners
              .filter(function (p) {
                // Skip completely empty rows to avoid backend validation errors
                return (
                  p &&
                  (p.PartnerFct ||
                    p.PartnerNo ||
                    p.DescriptionName ||
                    p.Address ||
                    p.AddrNr)
                );
              })
              .map(function (oPartner) {
                return that._cleanPartnerForPayload(oPartner);
              });
            if (aCleanPartners.length > 0) {
              oPayload.SpQuotPartnersSet = aCleanPartners;
            }
          }

          return oPayload;
        },

        /**
         * Builds the payload for update deep entity
         * @param {Object} params - Parameters object with isSimulate flag
         * @returns {Object} The payload object for OData update
         * @private
         */
        _buildUpdatePayload: function (params) {
          var oHeader = this.oDataView.Header;
          var oOrganization = this.oDataView.Organization || {};
          var aItems = this.oDataView.Items || [];
          var aPartners = this.oDataView.PartnerList || [];
          var that = this;

          // Build Header payload with existing ObjectId for update
          // Only include fields that exist in OData metadata
          var oPayload = {
            // Key fields for update
            Guid: oHeader.Guid || "",
            ObjectId: oHeader.ObjectId || "",

            // Control fields
            ProcessType: oHeader.ProcessType || "",
            IsSimulate: params.isSimulate || false,

            // Dealer/Customer fields
            Zzfld000093: oHeader.Zzfld000093 || "", // Dealer ID (Bayi Kodu)
            SoldToPartner: oHeader.SoldToPartner || "",
            SoldToAddrNr: oHeader.SoldToAddrNr || "",
            ConpPartner: oHeader.ConpPartner || "",
            ConpAddrNr: oHeader.ConpAddrNr || "",

            // Organization fields
            SalesOrg: oOrganization.SalesOrg || "",
            SalesOffice: oOrganization.SalesOffice || "",
            SalesOrgResp: oOrganization.SalesOrgResp || "",
            DisChannel: oOrganization.DisChannel || "",
            Division: oOrganization.Division || "",

            // Date fields
            PriceDate: this._formatDateForOData(oHeader.PriceDate) || null,
            PostingDate: this._formatDateForOData(oHeader.PostingDate) || null,
            ValidFromDate: this._formatDateForOData(oHeader.ValidFromDate) || null,
            ValidToDate: this._formatDateForOData(oHeader.ValidToDate) || null,
            Zneedbydate: this._formatDateForOData(oHeader.Zneedbydate) || null,

            // Currency fields
            Currency: oHeader.Currency || "",

            // Other header fields
            Description: oHeader.Description || "",
            Status: oHeader.Status || "",
            NetValue: this._parseNumberForOData(oHeader.NetValue),
            TaxAmount: this._parseNumberForOData(oHeader.TaxAmount),
            GrossValue: this._parseNumberForOData(oHeader.GrossValue),
            // ExchgRate removed - display-only field, not in OData entity
            DiscountCoin: this._parseIntegerForOData(oHeader.DiscountCoin)
          };

          // Copy any additional header fields that exist
          this._copyAdditionalHeaderFields(oHeader, oPayload);

          // Add SpQuotItemSet as deep entity (navigation property) - Items
          if (aItems && aItems.length > 0) {
            oPayload.SpQuotItemSet = aItems.map(function (oItem) {
              return that._cleanItemForPayload(oItem, oHeader.ObjectId);
            });
          }

          // Add SpQuotPartnersSet as deep entity (navigation property) - Partners
          if (aPartners && aPartners.length > 0) {
            var aCleanPartners = aPartners
              .filter(function (p) {
                return (
                  p &&
                  (p.PartnerFct ||
                    p.PartnerNo ||
                    p.DescriptionName ||
                    p.Address ||
                    p.AddrNr)
                );
              })
              .map(function (oPartner) {
                return that._cleanPartnerForPayload(oPartner, oHeader.ObjectId);
              });
            if (aCleanPartners.length > 0) {
              oPayload.SpQuotPartnersSet = aCleanPartners;
            }
          }

          return oPayload;
        },

        /**
         * Copies additional header fields from source to payload
         * Excludes metadata, navigation properties, and already copied fields
         * @param {Object} oSource - Source header object
         * @param {Object} oPayload - Target payload object
         * @private
         */
        _copyAdditionalHeaderFields: function (oSource, oPayload) {
          // Fields to exclude from automatic copy
          var aExcludedFields = [
            "__metadata",
            "__deferred",
            "Guid", // Already explicitly set in payload (for update)
            "DealerName", // Read-only field not in metadata
            "SoldToPartnerName",
            "ZznameShort", // Not in metadata
            "ZzvalSdate", // Not in metadata
            "ZzvalEdate", // Not in metadata
            "ZzcreTime",
            "ZzchgTime",
            "ZzcreDate",
            "ZzchgDate",
            "isEditing",
            "isDisplaying",
            // Already explicitly set in payload
            "ProcessType",
            "IsSimulate",
            "ObjectId",
            "Zzfld000093",
            "SoldToPartner",
            "SoldToAddrNr",
            "ConpPartner",
            "ConpAddrNr",
            "PriceDate",
            "PostingDate",
            "ValidFromDate",
            "ValidToDate",
            "Zneedbydate",
            "Currency",
            "Description",
            "Status",
            "NetValue",
            "TaxAmount",
            "GrossValue",
            "ExchgRate",
            "DiscountCoin",
            // Organization fields (already set from Organization object)
            "SalesOrg",
            "SalesOrgText",
            "SalesOffice",
            "SalesOfficeText",
            "SalesOrgResp",
            "SalesOrgRespText",
            "DisChannel",
            "DisChannelText",
            "Division",
            "DivisionText"
          ];

          // Copy fields that are not excluded
          for (var sKey in oSource) {
            if (oSource.hasOwnProperty(sKey)) {
              // Skip excluded fields
              if (aExcludedFields.indexOf(sKey) !== -1) {
                continue;
              }

              // Skip navigation properties (ending with "Set" or objects with "results")
              var value = oSource[sKey];
              if (sKey.endsWith("Set")) {
                continue;
              }
              if (typeof value === "object" && value !== null && !Array.isArray(value)) {
                if (value.results !== undefined || value.__deferred !== undefined) {
                  continue;
                }
              }

              // Skip empty Guid fields (Edm.Guid cannot be empty string)
              if (sKey.toLowerCase().includes("guid") && (value === "" || value === null || value === undefined)) {
                continue;
              }

              // Copy the value
              oPayload[sKey] = value;
            }
          }
        },

        /**
         * Cleans an item object for payload
         * Removes metadata and invalid fields
         * @param {Object} oItem - The item to clean
         * @param {String} sObjectId - Optional ObjectId for update
         * @returns {Object} Cleaned item object
         * @private
         */
        _cleanItemForPayload: function (oItem, sObjectId) {
          var oCleanItem = {};
          var isUpdate = !!sObjectId; // Update mi yoksa Create mi?

          // Fields to exclude from item
          var aExcludedFields = [
            "__metadata",
            "__deferred",
            "Parent", // Parent Guid - simülasyonda gönderilmemeli
            "ZzcreTime",
            "ZzchgTime",
            "ZzcreDate",
            "ZzchgDate",
            "isEditing",
            "isDisplaying",
            // Frontend-only display fields - not in OData metadata
            "UnitDesc",
            "ProductDesc",
            "ErrorFlag"
          ];

          // Decimal fields that must be converted to string for OData Edm.Decimal
          var aDecimalFields = [
            "Quantity",
            "NetPrice",
            "NetValue",
            "DiscPercent",
            "TaxAmount",
            "GrossValue",
            "GrossWeight",
            "FreightValue",
            "NetValueMan"
          ];

          // Create işleminde Guid'i de exclude et
          if (!isUpdate) {
            aExcludedFields.push("Guid"); // Backend tarafından otomatik generate edilir
          }

          // Copy all fields except excluded ones
          for (var sKey in oItem) {
            if (oItem.hasOwnProperty(sKey) && aExcludedFields.indexOf(sKey) === -1) {
              var value = oItem[sKey];

              // Skip deferred navigation properties
              if (typeof value === "object" && value !== null && value.__deferred !== undefined) {
                continue;
              }

              // Skip empty Guid fields (Edm.Guid cannot be empty string)
              if (sKey.toLowerCase().includes("guid") && (value === "" || value === null || value === undefined)) {
                continue;
              }

              // Convert decimal fields to string for OData Edm.Decimal type
              if (aDecimalFields.indexOf(sKey) !== -1) {
                // Use _parseNumberForOData to handle Turkish format (1.000,00)
                oCleanItem[sKey] = this._parseNumberForOData(value);
              } else {
                oCleanItem[sKey] = value;
              }
            }
          }

          // Note: Items entity doesn't have ObjectId field, only Guid is used as key

          return oCleanItem;
        },

        /**
         * Cleans a partner object for payload
         * Removes metadata and invalid fields
         * @param {Object} oPartner - The partner row to clean
         * @param {String} sObjectId - Optional ObjectId for update (currently unused, reserved for future)
         * @returns {Object} Cleaned partner object
         * @private
         */
        _cleanPartnerForPayload: function (oPartner, sObjectId) {
          var oCleanPartner = {};

          // Whitelist the fields we know exist on the partner entity
          var aAllowed = [
            "Guid",
            "PartnerFct",
            "PartnerNo",
            "AddrNr"
          ];

          aAllowed.forEach(function (k) {
            if (oPartner && oPartner[k] !== undefined) {
              oCleanPartner[k] = oPartner[k];
            }
          });

          // Never send empty string for Edm.Guid
          if (oCleanPartner.Guid === "" || oCleanPartner.Guid === null || oCleanPartner.Guid === undefined) {
            delete oCleanPartner.Guid;
          }

          // Remove metadata if it slipped in
          delete oCleanPartner.__metadata;
          delete oCleanPartner.__deferred;

          return oCleanPartner;
        },

        /**
         * Formats a Date object for OData
         * @param {Date|string} oDate - The date to format
         * @returns {string|null} - Formatted date string or null
         * @private
         */
        _formatDateForOData: function (oDate) {
          if (!oDate) {
            return null;
          }

          if (oDate instanceof Date) {
            var dateFormat = sap.ui.core.format.DateFormat.getDateTimeInstance({
              pattern: "yyyy-MM-ddTHH:mm:ss",
            });
            return dateFormat.format(oDate);
          }

          return oDate;
        },

        /**
         * Parses a Turkish formatted number string to a string representation of a decimal number
         * Handles Turkish format: 1.000,00 (. as thousand separator, , as decimal separator)
         * @param {string|number} value - The value to parse
         * @returns {string} String representation of the number suitable for OData
         * @private
         */
        _parseNumberForOData: function (value) {
          if (!value && value !== 0) {
            return "0";
          }

          // If already a number, convert to string
          if (typeof value === "number") {
            return String(value);
          }

          // If string, parse Turkish format
          if (typeof value === "string") {
            // Remove thousand separators (.)
            var cleanValue = value.replace(/\./g, "");
            // Replace decimal separator (,) with (.)
            cleanValue = cleanValue.replace(/,/g, ".");
            // Parse to float
            var numValue = parseFloat(cleanValue);
            // Return as string, or "0" if NaN
            return isNaN(numValue) ? "0" : String(numValue);
          }

          return "0";
        },

        /**
         * Parses integer value to OData format (Edm.Int32)
         * Ensures only integer values are sent, handles validation
         * @param {string|number} value - The value to parse
         * @returns {number} Integer value suitable for OData, defaults to 0
         * @private
         */
        _parseIntegerForOData: function (value) {
          if (!value && value !== 0) {
            return 0;
          }

          // If already a number, ensure it's an integer
          if (typeof value === "number") {
            return Math.floor(value);
          }

          // If string, parse to integer
          if (typeof value === "string") {
            var intValue = parseInt(value, 10);
            // Return integer, or 0 if NaN
            return isNaN(intValue) ? 0 : intValue;
          }

          return 0;
        },

        /**
         * Normalizes decimal fields in items from OData strings to JavaScript Numbers
         * @param {Array} aItems - The items array to normalize
         * @returns {Array} Normalized items array
         * @private
         */
        _normalizeItemDecimals: function (aItems) {
          if (!aItems || !Array.isArray(aItems)) {
            return [];
          }

          var aDecimalFields = [
            "Quantity",
            "NetPrice",
            "NetValue",
            "DiscPercent",
            "TaxAmount",
            "GrossValue",
            "GrossWeight",
            "FreightValue",
            "NetValueMan"
          ];

          aItems.forEach(function (oItem) {
            // Normalize decimal fields
            aDecimalFields.forEach(function (sKey) {
              if (oItem[sKey] && typeof oItem[sKey] === "string") {
                oItem[sKey] = parseFloat(oItem[sKey]);
              }
            });

            // Remove leading zeros from ItemNo
            if (oItem.ItemNo) {
              var iItemNo = parseInt(oItem.ItemNo, 10);
              if (!isNaN(iItemNo)) {
                oItem.ItemNo = String(iItemNo);
              }
            }

            // Remove leading zeros from ParentItemNo
            if (oItem.ParentItemNo) {
              var iParentItemNo = parseInt(oItem.ParentItemNo, 10);
              if (!isNaN(iParentItemNo)) {
                oItem.ParentItemNo = String(iParentItemNo);
              }
            }
          });

          return aItems;
        },

        /**
         * Populates the form fields from simulate response data
         * @param {Object} oData - The response data from createDeepEntity simulate call
         * @private
         */
        _populateFormFromSimulate: function (oData) {
          var that = this;

          // Show success message as toast
          MessageToast.show(this._getBundle().getText("simulateSuccess"));

          // Segment değişikliğini takip et
          var sOldSegment = this.oDataView.Header.Segment;

          // Backend'den dönen tüm header alanlarını otomatik olarak güncelle
          // Metadata ve navigation property'ler hariç
          var aExcludedFields = [
            "__metadata",
            "__deferred",
            "SpQuotItemSet",
            "SpQuotPartnersSet",
            "SpQuotTextSet",
            "SpQuotDocFlowSet",
            "SpQuotAttachmentSet"
          ];

          // Dönen tüm alanları oDataView.Header'a kopyala
          for (var sKey in oData) {
            if (oData.hasOwnProperty(sKey)) {
              // Exclude listesinde değilse
              if (aExcludedFields.indexOf(sKey) === -1) {
                var value = oData[sKey];

                // Navigation property kontrolü (object ve results/deferred içeriyorsa)
                if (typeof value === "object" && value !== null && !Array.isArray(value)) {
                  if (value.results !== undefined || value.__deferred !== undefined) {
                    continue;
                  }
                }

                // Değer undefined değilse güncelle
                if (value !== undefined) {
                  this.oDataView.Header[sKey] = value;
                }
              }
            }
          }

          // Update Items from deep entity response
          if (oData.SpQuotItemSet && oData.SpQuotItemSet.results) {
            var aItems = this._normalizeItemDecimals(oData.SpQuotItemSet.results);
            this.oDataView.Items = aItems;
            this.getModel("dealerModel").setProperty("/Items", aItems);
          }

          // Update Partners from deep entity response
          if (oData.SpQuotPartnersSet && oData.SpQuotPartnersSet.results) {
            this.oDataView.PartnerList = oData.SpQuotPartnersSet.results;
          }

          // Refresh the model to reflect changes in the UI
          this._bindView();
          this._getPartnerFctList();

          // Segment değiştiyse subsegment listesini güncelle
          var sNewSegment = this.oDataView.Header.Segment;
          if (sOldSegment !== sNewSegment && sNewSegment) {
            this._getSubsegmentList();
          }
        },

        /**
         * Handles OData errors from createDeepEntity operations
         * Parses error response (JSON/XML) and displays formatted error/warning messages
         * @param {Object} oError - The error object from OData call
         * @private
         */
        _handleCreateError: function (oError) {
          var that = this;

          // Set flag to prevent ErrorHandler from showing duplicate error message
          var oComponent = this.getOwnerComponent();
          if (oComponent) {
            oComponent._bErrorHandled = true;
          }

          var sDefaultMessage = that._getBundle().getText("errorText");
          var aErrors = [];     // severity: "error"
          var aWarnings = [];   // severity: "warning" or "info"
          var sMainMessage = "";

          try {
            if (oError.responseText) {
              // Try to parse as JSON first
              if (oError.responseText.startsWith("{")) {
                var oErrorResponse = JSON.parse(oError.responseText);

                // Get main error message
                if (oErrorResponse.error && oErrorResponse.error.message) {
                  sMainMessage = oErrorResponse.error.message.value;
                }

                // Parse errordetails array
                if (oErrorResponse.error && oErrorResponse.error.innererror &&
                  oErrorResponse.error.innererror.errordetails &&
                  Array.isArray(oErrorResponse.error.innererror.errordetails)) {

                  var aErrorDetails = oErrorResponse.error.innererror.errordetails;

                  aErrorDetails.forEach(function (oDetail) {
                    var sMessage = oDetail.message || "";
                    var sSeverity = (oDetail.severity || "").toLowerCase();
                    var sCode = oDetail.code || "";

                    if (sMessage) {
                      // Classify based on severity
                      if (sSeverity === "error") {
                        aErrors.push({
                          code: sCode,
                          message: sMessage,
                          type: "Error"
                        });
                      } else if (sSeverity === "warning") {
                        aWarnings.push({
                          code: sCode,
                          message: sMessage,
                          type: "Warning"
                        });
                      } else if (sSeverity === "info") {
                        aWarnings.push({
                          code: sCode,
                          message: sMessage,
                          type: "Information"
                        });
                      }
                    }
                  });
                }
              }
              // Try to parse as XML
              else if (oError.responseText.startsWith("<?xml") || oError.responseText.startsWith("<")) {
                var parser = new DOMParser();
                var xmlDoc = parser.parseFromString(oError.responseText, "text/xml");

                // Get main message
                var mainMessageNode = xmlDoc.getElementsByTagName("message")[0];
                if (mainMessageNode) {
                  sMainMessage = mainMessageNode.textContent.trim();
                }

                var errorDetailsNodes = xmlDoc.getElementsByTagName("errordetail");

                for (var i = 0; i < errorDetailsNodes.length; i++) {
                  var msgNode = errorDetailsNodes[i].getElementsByTagName("message")[0];
                  var severityNode = errorDetailsNodes[i].getElementsByTagName("severity")[0];
                  var codeNode = errorDetailsNodes[i].getElementsByTagName("code")[0];

                  if (msgNode) {
                    var sMessage = msgNode.textContent.trim();
                    var sSeverity = severityNode ? severityNode.textContent.trim().toLowerCase() : "";
                    var sCode = codeNode ? codeNode.textContent.trim() : "";

                    if (sSeverity === "error") {
                      aErrors.push({
                        code: sCode,
                        message: sMessage,
                        type: "Error"
                      });
                    } else if (sSeverity === "warning") {
                      aWarnings.push({
                        code: sCode,
                        message: sMessage,
                        type: "Warning"
                      });
                    } else if (sSeverity === "info") {
                      aWarnings.push({
                        code: sCode,
                        message: sMessage,
                        type: "Information"
                      });
                    }
                  }
                }
              }
            }
          } catch (e) {
            console.error("Error parsing error response:", e);
          }

          // Determine display method based on error/warning presence
          var bHasErrors = aErrors.length > 0;
          var bHasWarnings = aWarnings.length > 0;

          if (bHasErrors) {
            // Show popup with all errors and warnings
            this._showErrorPopup(aErrors, aWarnings, sMainMessage, sDefaultMessage);
          } else if (bHasWarnings) {
            // Add to message popover (bottom-left triangle icon)
            this._addToMessagePopover(aWarnings, false);
          } else if (sMainMessage) {
            // Fallback: show main message in popup
            MessageBox.error(sMainMessage, {
              styleClass: "sapUiSizeCompact"
            });
          } else {
            // Default error message
            MessageBox.error(sDefaultMessage, {
              styleClass: "sapUiSizeCompact"
            });
          }
        },

        /**
         * Shows error messages in MessagePopover (no popup)
         * @param {Array} aErrors - Array of error objects
         * @param {Array} aWarnings - Array of warning objects
         * @param {string} sMainMessage - Main error message (unused)
         * @param {string} sDefaultMessage - Default error message (unused)
         * @private
         */
        _showErrorPopup: function (aErrors, aWarnings, sMainMessage, sDefaultMessage) {
          var that = this;

          // Add to message popover
          var aAllItems = aErrors.concat(aWarnings);
          var bHasErrors = aErrors.length > 0;

          if (aAllItems.length > 0) {
            this._addToMessagePopover(aAllItems, bHasErrors);

            // Automatically open MessagePopover to show the errors
            var oMessageButton = this.getView().byId("messageButtonHeader");
            if (oMessageButton) {
              // Use setTimeout to ensure the popover is created
              setTimeout(function () {
                that._openMessagePopover(oMessageButton);
              }, 100);
            }
          }
        },

        /**
         * Adds messages to the MessagePopover (bottom-left triangle icon)
         * Updates the detailView model with message count and error status
         * @param {Array} aMessages - Array of message objects with {message, type}
         * @param {boolean} bHasErrors - Whether there are error type messages
         * @private
         */
        _addToMessagePopover: function (aMessages, bHasErrors) {
          var oMessageManager = Core.getMessageManager();
          var oMessageProcessor = new ControlMessageProcessor();
          oMessageManager.registerMessageProcessor(oMessageProcessor);

          // Clear previous messages
          oMessageManager.removeAllMessages();

          // Count errors if not provided
          var bErrorsExist = bHasErrors;
          if (typeof bHasErrors === 'undefined') {
            bErrorsExist = aMessages.some(function (oMsg) {
              return oMsg.type === "Error";
            });
          }

          // Add new messages
          aMessages.forEach(function (oMsg) {
            var sType = sap.ui.core.MessageType.Error;
            if (oMsg.type === "Warning") {
              sType = sap.ui.core.MessageType.Warning;
            } else if (oMsg.type === "Information") {
              sType = sap.ui.core.MessageType.Information;
            }

            // Format message with code if available
            var sMessageText = oMsg.code ? "[" + oMsg.code + "] " + oMsg.message : oMsg.message;

            oMessageManager.addMessages(
              new Message({
                message: sMessageText,
                type: sType,
                code: oMsg.code || "",
                additionalText: oMsg.code || "",
                processor: oMessageProcessor
              })
            );
          });

          // Update detailView model with message count and error status
          var oViewModel = this.getModel("detailView");
          if (oViewModel) {
            oViewModel.setProperty("/messageCount", aMessages.length);
            oViewModel.setProperty("/hasErrors", bErrorsExist);
          }
        },

        /**
         * OData'ya gönderilmemesi gereken alanları temizler
         * @param {object} data - Temizlenecek veri objesi
         * @returns {object} - Temizlenmiş veri objesi
         */
        removeInvalidODataFields: function (data) {
          // Backend tarafından kabul edilmeyen alanlar
          var invalidFields = [
            "DealerName", // Read-only alan, backend tarafından kabul edilmiyor
            "ZzcreTime",
            "ZzchgTime",
            "ZzcreDate",
            "ZzchgDate",
            "isEditing",
            "isDisplaying"
          ];

          // Ana obje üzerinden geçersiz alanları sil
          invalidFields.forEach(function (field) {
            delete data[field];
          });

          return data;
        },

        cleanEntity: function (entity) {
          // 0) primitive / null / undefined ise aynen dön
          if (entity == null || typeof entity !== "object") {
            return entity;
          }

          var clean = {};

          // 1) Kök metadata'sını kopyala
          if (entity.__metadata) {
            clean.__metadata = {
              id: entity.__metadata.id,
              uri: entity.__metadata.uri,
              type: entity.__metadata.type,
            };
          }

          // 2) Diğer tüm property'leri dolaş
          Object.keys(entity).forEach(function (key) {
            if (key === "__metadata" || key === "__deferred") {
              return;
            }
            var val = entity[key];

            // 3a) Eğer doğrudan Array ise, her elemanı temizle
            if (Array.isArray(val)) {
              clean[key] = val.map(function (item) {
                // recursive temizle
                var o = this.cleanEntity(item);
                // ve nested metadata'sını sil
                delete o.__metadata;
                return o;
              }, this);
            }
            // 3b) Eğer OData feed objesi (val.results bir array ise)
            else if (
              val &&
              typeof val === "object" &&
              Array.isArray(val.results)
            ) {
              clean[key] = val.results.map(function (item) {
                var o = this.cleanEntity(item);
                delete o.__metadata;
                return o;
              }, this);
            }
            // 4) Diğer tüm property'leri aynen aktar
            else {
              clean[key] = val;
            }
          }, this); // forEach'e thisArg olarak controller'ı verdik

          return clean;
        },

        _isControlEditable: function (sId) {
          var oControl = this.getView().byId(sId);
          // Check both getEditable and getEnabled for different control types
          if (oControl) {
            if (oControl.getEditable) {
              return oControl.getEditable();
            } else if (oControl.getEnabled) {
              return oControl.getEnabled();
            }
          }
          return false;
        },

        _checkForm: function (simObj) {
          var errorList = [];

          // Simülasyon sırasında zorunluluk kontrollerini atla
          if (simObj && simObj.isSimulate === true) {
            return true;
          }

          //Zorunlu alana kontrollerini yapyoruz.
          if (
            (this.oDataView.Header.Zzfld000093 === "" ||
              this.oDataView.Header.Zzfld000093 === undefined) &&
            this._isControlEditable("idInputDealerId")
          ) {
            errorList.push({
              text: this._getBundle().getText("dealerIdEmpty"),
              type: "Error",
            });
            this.oDataView.Error.ValueStateDealerId = "Error";
          } else {
            this.oDataView.Error.ValueStateDealerId = "None";
          }

          if (
            (this.oDataView.Header.ZznameShort === "" ||
              this.oDataView.Header.ZznameShort === undefined) &&
            this._isControlEditable("idInputNameshort")
          ) {
            errorList.push({
              text: this._getBundle().getText("dealerShortNameEmpty"),
              type: "Error",
            });
            this.oDataView.Error.ValueStateNameShort = "Error";
          } else {
            this.oDataView.Error.ValueStateNameShort = "None";
          }

          // SoldToPartner (Sipariş Veren) validation - required field
          if (
            (this.oDataView.Header.SoldToPartner === "" ||
              this.oDataView.Header.SoldToPartner === undefined ||
              this.oDataView.Header.SoldToPartner === null) &&
            this._isControlEditable("idInputSoldToPartner")
          ) {
            errorList.push({
              text: this._getBundle().getText("soldToPartnerEmpty"),
              type: "Error",
            });
          }

          // Segment validation - required field
          if (
            (this.oDataView.Header.Segment === "" ||
              this.oDataView.Header.Segment === undefined ||
              this.oDataView.Header.Segment === null) &&
            this._isControlEditable("segmentSelect")
          ) {
            errorList.push({
              text: this._getBundle().getText("segmentEmpty"),
              type: "Error",
            });
          }

          // SubSegment validation - required field
          if (
            (this.oDataView.Header.SubSegment === "" ||
              this.oDataView.Header.SubSegment === undefined ||
              this.oDataView.Header.SubSegment === null) &&
            this._isControlEditable("subsegmentSelect")
          ) {
            errorList.push({
              text: this._getBundle().getText("subsegmentEmpty"),
              type: "Error",
            });
          }

          // Source (Kaynak) validation - required field
          if (
            (this.oDataView.Header.Source === "" ||
              this.oDataView.Header.Source === undefined ||
              this.oDataView.Header.Source === null) &&
            this._isControlEditable("sourceSelect")
          ) {
            errorList.push({
              text: this._getBundle().getText("sourceEmpty"),
              type: "Error",
            });
          }

          // Pmnttrms (Ödeme Koşulu) validation - required field
          if (
            (this.oDataView.Header.Pmnttrms === "" ||
              this.oDataView.Header.Pmnttrms === undefined ||
              this.oDataView.Header.Pmnttrms === null) &&
            this._isControlEditable("paymentTermsSelect")
          ) {
            errorList.push({
              text: this._getBundle().getText("paymentTermsEmpty"),
              type: "Error",
            });
          }

          // Status (Durum) validation - required field
          if (
            (this.oDataView.Header.Status === "" ||
              this.oDataView.Header.Status === undefined ||
              this.oDataView.Header.Status === null) &&
            this._isControlEditable("statusSelect")
          ) {
            errorList.push({
              text: this._getBundle().getText("statusEmpty"),
              type: "Error",
            });
          }

          // Currency (Para Birimi) validation - required field
          if (
            (this.oDataView.Header.Currency === "" ||
              this.oDataView.Header.Currency === undefined ||
              this.oDataView.Header.Currency === null) &&
            this._isControlEditable("currencyComboBox")
          ) {
            errorList.push({
              text: this._getBundle().getText("currencyEmpty"),
              type: "Error",
            });
          }

          // ValidFromDate (Geçerlilik Başlangıcı) validation - required field
          if (
            (this.oDataView.Header.ValidFromDate === "" ||
              this.oDataView.Header.ValidFromDate === undefined ||
              this.oDataView.Header.ValidFromDate === null) &&
            this._isControlEditable("idValidFromDate")
          ) {
            errorList.push({
              text: this._getBundle().getText("validFromDateEmpty"),
              type: "Error",
            });
          }

          // ValidToDate (Geçerlilik Bitişi) validation - required field
          if (
            (this.oDataView.Header.ValidToDate === "" ||
              this.oDataView.Header.ValidToDate === undefined ||
              this.oDataView.Header.ValidToDate === null) &&
            this._isControlEditable("idValidToDate")
          ) {
            errorList.push({
              text: this._getBundle().getText("validToDateEmpty"),
              type: "Error",
            });
          }

          // PriceDate (Fiyatlandırma) validation - required field
          if (
            (this.oDataView.Header.PriceDate === "" ||
              this.oDataView.Header.PriceDate === undefined ||
              this.oDataView.Header.PriceDate === null) &&
            this._isControlEditable("idPriceDate")
          ) {
            errorList.push({
              text: this._getBundle().getText("priceDateEmpty"),
              type: "Error",
            });
          }

          // Zneedbydate (Müşteri Talep Tarihi) validation - required field
          if (
            (this.oDataView.Header.Zneedbydate === "" ||
              this.oDataView.Header.Zneedbydate === undefined ||
              this.oDataView.Header.Zneedbydate === null) &&
            this._isControlEditable("idCustomerNeedByDate")
          ) {
            errorList.push({
              text: this._getBundle().getText("customerNeedByDateEmpty"),
              type: "Error",
            });
          }

          this._bindView();
          //if(this._messagePopover === undefined && errorList.length > 0){
          if (errorList.length > 0) {
            MessageToast.show(this._getBundle().getText("checkError"));
          }

          this._createPopover();
          this._mapErrorList(errorList);

          // Hata olduğunda MessagePopover'ı otomatik olarak aç
          if (errorList.length > 0) {
            var oMessageButton = this.getView().byId("messageButtonHeader");
            if (oMessageButton && this._messagePopover) {
              // Popover'ı aç
              this._messagePopover.openBy(oMessageButton);
            }
            return false;
          } else {
            return true;
          }
        },

        handleChangeParaBirimi: function (oEvent) {
          var bindingPath = oEvent
            .getSource()
            .getBinding("selectedKey")
            .getPath();
          var selectedKey = oEvent.getSource().getSelectedKey();

          if (bindingPath === "/Dealer/ZzCurrency") {
            if (!this.oDataView.Header.ZztargtAmtCurr) {
              this.oDataView.Header.ZztargtAmtCurr = selectedKey;
            }
            if (!this.oDataView.Header.ZzcostExptCurr) {
              this.oDataView.Header.ZzcostExptCurr = selectedKey;
            }
          }
        },

        _dateEdit: function () {
          //Çalışan kod bu şekildeydi
          /* this.oDataView.Quot.ZzvalSdate = new Date(
            this.oDataView.Quot.ZzvalSdate
          );
          this.oDataView.Quot.ZzvalEdate = new Date(
            this.oDataView.Quot.ZzvalEdate
          ); */

          /* var sRaw = this.oDataView.Header.ZzvalSdate;
         
          // Eğer sRaw null/""/undefined ya da invalid bir tarihse null ata,
          // aksi halde JS Date’e çevir
          var oDate = sRaw ? new Date(sRaw) : null;
         
          if (isNaN(oDate?.getTime())) {
            oDate = null;
          }
         
          this.oDataView.DeQuotaler.ZzvalSdate = oDate;
         
          // aynı mantığı bitiş tarihi için de uygula
          var eRaw = this.oDataView.Header.ZzvalEdate;
          var oDate2 = eRaw ? new Date(eRaw) : null;
         
          if (isNaN(oDate2?.getTime())) {
            oDate2 = null;
          }
         
          this.oDataView.Header.ZzvalEdate = oDate2; */
        },

        onMessagesButtonPress: function (oEvent) {
          // Toggle logic like ZASCQUOTATIONS_COPY/utils/Validator.js
          if (this._messagePopover && this._messagePopover.isOpen()) {
            this._messagePopover.close();
          } else {
            this._openMessagePopover(oEvent.getSource());
          }
        },

        /**
         * Opens the MessagePopover programmatically
         * Uses oEvent.getSource() pattern from ZASCQUOTATIONS_COPY
         * @param {sap.ui.core.Control} oButton - The button that triggered the event
         * @private
         */
        _openMessagePopover: function (oButton) {
          var oMessageManager = Core.getMessageManager();

          // Create popover if it doesn't exist
          if (!this._messagePopover) {
            this._messagePopover = new MessagePopover({
              items: {
                path: "message>/",
                template: new MessagePopoverItem({
                  description: "{message>description}",
                  type: "{message>type}",
                  title: "{message>message}",
                }),
              },
            });
            // Bind MessageManager's model to the popover
            this._messagePopover.setModel(oMessageManager.getMessageModel(), "message");
          }

          // Open the popover
          this._messagePopover.openBy(oButton);
        },

        _mapErrorList: function (errors) {
          var oMessageProcessor = new ControlMessageProcessor();
          var oMessageManager = Core.getMessageManager();
          oMessageManager.registerMessageProcessor(oMessageProcessor);

          oMessageManager.removeAllMessages();
          for (var m = 0; m < errors.length; m++) {
            oMessageManager.addMessages(
              new Message({
                message: errors[m].text,
                type: errors[m].type,
                processor: oMessageProcessor,
              })
            );
          }

          // Update messageCount and hasErrors for the message button
          var oDetailViewModel = this.getModel("detailView");
          if (oDetailViewModel) {
            oDetailViewModel.setProperty("/messageCount", errors.length);
            oDetailViewModel.setProperty("/hasErrors", errors.length > 0);
          }
        },

        _createPopover: function () {
          var oMessageManager = Core.getMessageManager();
          var oView = this.getView();

          // MessageManager model'ini view'a bağla
          oView.setModel(oMessageManager.getMessageModel(), "message");

          // Create popover if it doesn't exist (same pattern as _openMessagePopover)
          if (!this._messagePopover) {
            this._messagePopover = new MessagePopover({
              items: {
                path: "message>/",
                template: new MessagePopoverItem({
                  description: "{message>description}",
                  type: "{message>type}",
                  title: "{message>message}",
                }),
              },
            });
            this._messagePopover.setModel(oMessageManager.getMessageModel(), "message");
          }
        },

        _onMetadataLoaded: function () {
          // Store original busy indicator delay for the detail view
          var iOriginalViewBusyDelay = this.getView().getBusyIndicatorDelay(),
            oViewModel = this.getModel("detailView");

          // Make sure busy indicator is displayed immediately when
          // detail view is displayed for the first time
          oViewModel.setProperty("/delay", 0);

          // Binding the view will set it to not busy - so the view is always busy if it is not bound
          oViewModel.setProperty("/busy", true);
          // Restore original busy indicator delay for the detail view
          oViewModel.setProperty("/delay", iOriginalViewBusyDelay);
        },

        /**
         * Set the full screen mode to false and navigate to list page
         */
        onCloseDetailPress: function () {
          this.getModel("appView").setProperty(
            "/actionButtonsInfo/midColumn/fullScreen",
            false
          );
          // No item should be selected on list after detail page is closed
          if (
            this.getOwnerComponent().oListSelector.clearMasterListSelection !==
            undefined
          ) {
            this.getOwnerComponent().oListSelector.clearMasterListSelection();
          }

          this.getRouter().navTo("list");
        },

        /**
         * Toggle between full and non full screen mode.
         */
        toggleFullScreen: function () {
          var bFullScreen = this.getModel("appView").getProperty(
            "/actionButtonsInfo/midColumn/fullScreen"
          );
          this.getModel("appView").setProperty(
            "/actionButtonsInfo/midColumn/fullScreen",
            !bFullScreen
          );
          if (!bFullScreen) {
            // store current layout and go full screen
            this.getModel("appView").setProperty(
              "/previousLayout",
              this.getModel("appView").getProperty("/layout")
            );
            this.getModel("appView").setProperty(
              "/layout",
              "MidColumnFullScreen"
            );
          } else {
            // reset to previous layout
            this.getModel("appView").setProperty(
              "/layout",
              this.getModel("appView").getProperty("/previousLayout")
            );
          }
        },

        onPressEdit: function () {
          var that = this;
          this.getModel("detailView").setProperty("/editButton", false);
          this.getModel("detailView").setProperty("/saveButton", true);
          this.getModel("detailView").setProperty("/cancelButton", true);
          this.oDataView.formEditable = true;

          // Unit descriptions refresh
          var aItems = this.getModel("dealerModel").getProperty("/Items") || [];
          aItems.forEach(function (oItem, iIndex) {
            if (oItem.ProductId && oItem.Unit) {
              that._getUnitList(oItem.ProductId).then(function (aUnits) {
                if (aUnits && aUnits.length > 0) {
                  var oFound = aUnits.find(function (u) { return u.Key === oItem.Unit; });
                  if (oFound) {
                    that.getModel("dealerModel").setProperty("/Items/" + iIndex + "/UnitDesc", oFound.Value);
                  }
                }
              }).catch(function (error) {
                console.error("Unit refresh error for item " + iIndex, error);
              });
            }
          });

          this._bindView();
        },

        onPressCancel: function (oEvent) {
          var that = this;
          sap.m.MessageBox.confirm(
            "Yaptığınız değişiklikler kaybolacak. İptal etmek istediğinizden emin misiniz?",
            {
              title: "Onay",
              actions: [
                sap.m.MessageBox.Action.OK,
                sap.m.MessageBox.Action.CANCEL,
              ],
              emphasizedAction: sap.m.MessageBox.Action.OK,
              onClose: function (oAction) {
                if (oAction === sap.m.MessageBox.Action.OK) {
                  // OK'e tıklanırsa işlemi yap

                  if (that.oDataView.selectedRoute == "BelgeOlustur") {
                    that.getRouter().navTo("list");
                  } else {
                    that._getDocumentDetail(that.oDataView.Header.Guid);
                  }
                } else {
                  // Cancel'a tıklanırsa işlem yapma
                }
              },
            }
          );
        },

        onPressSave: function (oEvent) {
          var isOkey = this._checkForm({ isSimulate: false });
          var that = this;
          if (isOkey === true) {
            // Yeni belge mi yoksa mevcut belge güncellemesi mi kontrol et
            var isNewDocument = that.oDataView.selectedRoute === "BelgeOlustur";

            // Yeni belge için farklı mesaj göster
            var sConfirmMessage = isNewDocument
              ? this._getBundle().getText("confirmCreateQuotation")
              : this._getBundle().getText("areYouSure");

            MessageBox.confirm(sConfirmMessage, {
              onClose: function (action) {
                if (action === "OK") {
                  if (isNewDocument) {
                    that._postForm(false);
                  } else {
                    that._postFormUpdate(false);
                  }
                }
              },
            });
          }
        },

        onPressSimulate: function (oEvent) {
          var that = this;

          // oDataView kontrolü
          if (!that.oDataView) {
            MessageBox.error("Form verileri yüklenemedi. Lütfen sayfayı yenileyin.");
            return;
          }

          var isOkey = this._checkForm({ isSimulate: true });

          if (isOkey === true) {
            // Simülasyon için onay dialogu gösterme, direkt çalıştır
            if (that.oDataView.selectedRoute === "BelgeOlustur") {
              that._postForm(true);
            } else {
              that._postFormUpdate(true);
            }
          }
        },

        _getCountryList: function () {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          return new Promise((resolve, reject) => {
            var sObjectId = this.oDataView?.Quot?.ObjectId;
            if (!sObjectId) {
              // If ObjectId is missing, resolve immediately with empty array to avoid error
              resolve([]);
              return;
            }

            var GeneralFilters = [
              new sap.ui.model.Filter(
                "RECORD_ID",
                sap.ui.model.FilterOperator.EQ,
                sObjectId
              ),
            ];

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ZZADDR_TYPE",
                },
              ],
            };

            aReadFilters.push(
              new sap.ui.model.Filter(
                "Input",
                sap.ui.model.FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                var arrayList = JSON.parse(oData.results[0].Output).ZZADDR_TYPE;
                that.oDataView.AddressTypeList = arrayList;
                that._bindView();
              },
              error: function (oError) {
                reject(oError);
              }
            });
          });
        },

        handleChangeCountry: function (oEvent) {
          var selectedCountry = oEvent.getSource().getSelectedKey();
          this._getRegionList(selectedCountry);
        },

        handleChangeRegion: function (oEvent) {
          var selectedCountry = this.oDataView.Address.Zzcountry;
          var selectedCity = oEvent.getSource().getSelectedKey();
          this._getDistrictList(selectedCountry, selectedCity);
        },

        _getRegionList: function (countryCode) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          return new Promise((resolve, reject) => {
            var GeneralFilters = [
              new sap.ui.model.Filter(
                "LAND1",
                sap.ui.model.FilterOperator.EQ,
                countryCode
              ),
            ];

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ZZREGION",
                },
              ],
            };

            aReadFilters.push(
              new sap.ui.model.Filter(
                "Input",
                sap.ui.model.FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                var arrayList = JSON.parse(oData.results[0].Output).ZZREGION;
                that.oDataView.RegionList = arrayList;
                that._bindView();
                resolve(arrayList);
              },
              error: function (oError) {
                reject(oError); // Hata olursa reddet
              },
            });
          });
        },

        _getDistrictList: function (countryCode, cityCode) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          return new Promise((resolve, reject) => {
            var GeneralFilters = [
              new sap.ui.model.Filter(
                "LAND1",
                sap.ui.model.FilterOperator.EQ,
                countryCode
              ),
              new sap.ui.model.Filter(
                "REGION",
                sap.ui.model.FilterOperator.EQ,
                cityCode
              ),
            ];

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ZZCITY_CODE",
                },
              ],
            };

            aReadFilters.push(
              new sap.ui.model.Filter(
                "Input",
                sap.ui.model.FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                var arrayList = JSON.parse(oData.results[0].Output).ZZCITY_CODE;
                that.oDataView.DistrictList = arrayList;
                that._bindView();
                resolve(arrayList);
              },
              error: function (oError) {
                reject(oError); // Hata olursa reddet
              },
            });
          });
        },

        onInputLiveChange: function (oEvent) {
          var sValue = oEvent.getParameter("value"); // Kullanıcının yazdığı değeri alıyoruz
          sValue = sValue.toUpperCase(); // Küçük harfleri büyük harfe çeviriyoruz

          oEvent.getSource().setValue(sValue); // Değeri Input alanına geri set ediyoruz
        },

        _getBundle: function () {
          return this.getOwnerComponent().getModel("i18n").getResourceBundle();
        },

        /* =========================================================== */
        /* Sold To Partner (Sipariş Veren) Value Help Functions        */
        /* =========================================================== */

        /**
         * Handler for Sold To Partner suggestion (Akıllı Arama)
         * @param {sap.ui.base.Event} oEvent - The suggest event
         * @public
         */
        onSoldToPartnerSuggest: function (oEvent) {
          var sTerm = oEvent.getParameter("suggestValue");
          var that = this;

          // Eğer 3 karakterden az girilmişse listeleme yapma
          if (!sTerm || sTerm.length < 3) {
            var oEmptyModel = new JSONModel([]);
            this.getView().setModel(oEmptyModel, "SoldToPartySuggest");
            return;
          }

          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          // _fetchSoldToPartnerList fonksiyonunu arama terimi ile çağırıyoruz
          this._fetchSoldToPartnerList(sProcessType, sDealerId, sTerm).then(function (aSoldToPartners) {
            var oSuggestModel = new JSONModel(aSoldToPartners);
            that.getView().setModel(oSuggestModel, "SoldToPartySuggest");
          }).catch(function (oError) {
            console.error("Sipariş Veren suggest hatası: ", oError);
            that.getView().setModel(new JSONModel([]), "SoldToPartySuggest");
          });
        },

        /**
         * Handler for Sold To Partner selection from suggestion list
         * @param {sap.ui.base.Event} oEvent - The selection event
         * @public
         */
        onSoldToPartnerSelect: function (oEvent) {
          var oSelectedItem = oEvent.getParameter("selectedItem");

          if (!oSelectedItem) {
            return;
          }

          var oCtx = oSelectedItem.getBindingContext("SoldToPartySuggest");
          var oData = oCtx.getObject();

          // Build full name from Fullname or fallback to Name1
          var sFullName = oData.Fullname ? oData.Fullname : (oData.Name1 || "");

          // Update dealerModel with selected partner
          this.getModel("dealerModel").setProperty("/Header/SoldToPartner", oData.Partner);
          this.getModel("dealerModel").setProperty("/Header/SoldToPartnerName", sFullName.trim());

          // Clear all dependent fields when SoldToPartner changes
          this.getModel("dealerModel").setProperty("/Header/SoldToAddrNr", "");
          this.getModel("dealerModel").setProperty("/Header/ConpPartner", "");
          this.getModel("dealerModel").setProperty("/Header/Segment", "");
          this.getModel("dealerModel").setProperty("/Header/SubSegment", "");
          this.getModel("dealerModel").setProperty("/Header/EquiSernr", "");
          this.getModel("dealerModel").setProperty("/Header/EquiModel", "");

          this.getModel("dealerModel").refresh();

          // Fetch SoldToPartner Address list
          var sProcessType = this.oDataView.Header.ProcessType;
          this._fetchSoldToPartnerAddressList(oData.Partner, sProcessType);

          // Fetch Contact Person list
          this._getContactPersonList(oData.Partner);

          // Fetch Segment list
          this._getSegmentList();

          // Fetch EquiSernr list
          this._getEquiSernrList();
        },

        /**
         * Handler for Customer Link Press (Sipariş Veren No)
         * Navigates to customer master data (BP card)
         * @public
         */
        onCustomerLinkPress: function () {
          var that = this;
          var sSoldToPartner = this.oDataView.Header ? this.oDataView.Header.SoldToPartner : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          if (!sSoldToPartner || !sDealerId) {
            MessageToast.show("Eksik parametreler: Sipariş Veren No veya Dealer ID bulunamadı!");
            return;
          }

          // FLP CrossApplicationNavigation servisini async yükleyip navigate et
          sap.ushell.Container.getServiceAsync("CrossApplicationNavigation").then(function (oCrossAppNav) {
            // Check if async method exists (newer versions)
            if (oCrossAppNav.hrefForExternalAsync) {
              oCrossAppNav.hrefForExternalAsync({
                target: {
                  semanticObject: "ZASC_BP_SEM",
                  action: "display&/HeaderSet/" + sDealerId + "/" + sSoldToPartner
                }
              }).then(function (sHref) {
                sap.m.URLHelper.redirect(sHref, true);
              });
            } else {
              // Fallback to synchronous method (older available versions)
              var sHref = oCrossAppNav.hrefForExternal({
                target: {
                  semanticObject: "ZASC_BP_SEM",
                  action: "display&/HeaderSet/" + sDealerId + "/" + sSoldToPartner
                }
              });

              if (sHref) {
                sap.m.URLHelper.redirect(sHref, true);
              }
            }
          }).catch(function (oError) {
            console.error("CrossApplicationNavigation servisi yüklenemedi: ", oError);
            MessageToast.show("Navigasyon hatası: Müşteri kartına yönlendirme başarısız!");
          });
        },

        /**
         * Opens the Sold To Partner value help dialog (kept for backward compatibility)
         * @public
         */
        onSoldToPartnerValueHelpRequest: function () {
          var that = this;
          var oView = this.getView();

          var sProcessType = this.oDataView.Header.ProcessType;
          var sDealerId = this.oDataView.Header.Zzfld000093;

          this._fetchSoldToPartnerList(sProcessType, sDealerId).then(function (aSoldToPartners) {
            if (!that._oSoldToPartnerDialog) {
              sap.ui.core.Fragment.load({
                id: oView.getId(),
                name: "com.borusan.ascSpQuotation.view.SoldToPartnerDialog",
                controller: that
              }).then(function (oDialog) {
                that._oSoldToPartnerDialog = oDialog;
                oView.addDependent(that._oSoldToPartnerDialog);

                var oJsonModel = new JSONModel(aSoldToPartners);
                that._oSoldToPartnerDialog.setModel(oJsonModel, "SoldToPartners");
                that._oSoldToPartnerDialog.open();
              });
            } else {
              var oJsonModel = new JSONModel(aSoldToPartners);
              that._oSoldToPartnerDialog.setModel(oJsonModel, "SoldToPartners");
              that._oSoldToPartnerDialog.open();
            }
          });
        },

        /**
         * Fetches Sold To Partner list from GenericVH
         * @param {string} sProcessType - Process type
         * @param {string} sDealerId - Dealer ID
         * @param {string} sSearchQuery - Optional search query
         * @returns {Promise} Promise resolving to array of partners
         * @private
         */
        _fetchSoldToPartnerList: function (sProcessType, sDealerId, sSearchQuery) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [
              new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType)
            ];

            if (sDealerId) {
              GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
            }

            // Add search query filter if provided
            if (sSearchQuery) {
              GeneralFilters.push(new Filter("SEARCH_QUERY", FilterOperator.Contains, sSearchQuery));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "SOLD_TO_PARTNER",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            BusyIndicator.show();

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                BusyIndicator.hide();
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aPartners = oParsed.SOLD_TO_PARTNER || [];
                    // Filter out empty objects (objects with no Partner value)
                    aPartners = aPartners.filter(function (item) {
                      return item && item.Partner;
                    });
                    resolve(aPartners);
                  } else {
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (SoldToPartner): ", e);
                  resolve([]);
                }
              },
              error: function (oError) {
                BusyIndicator.hide();
                reject(oError);
              },
            });
          });
        },

        /**
         * Handler for Sold To Partner item selection
         * Sets SoldToParty and SoldToPartyName in the model
         * @param {sap.ui.base.Event} oEvent - The item press event
         * @public
         */
        onSoldToPartnerItemPress: function (oEvent) {
          var oSelectedItem = oEvent.getParameter("listItem");

          if (!oSelectedItem) {
            return;
          }

          var oCtx = oSelectedItem.getBindingContext("SoldToPartners");
          var oData = oCtx.getObject();

          // Build full name from Name1 and Name2
          var sFullName = (oData.Name1 || "") + (oData.Name2 ? " " + oData.Name2 : "");

          this.getModel("dealerModel").setProperty("/Header/SoldToPartner", oData.Partner);
          this.getModel("dealerModel").setProperty("/Header/SoldToPartnerName", sFullName.trim());

          // Clear all dependent fields when SoldToPartner changes
          this.getModel("dealerModel").setProperty("/Header/SoldToAddrNr", "");
          this.getModel("dealerModel").setProperty("/Header/ConpPartner", "");
          this.getModel("dealerModel").setProperty("/Header/Segment", "");
          this.getModel("dealerModel").setProperty("/Header/SubSegment", "");
          this.getModel("dealerModel").setProperty("/Header/EquiSernr", "");
          this.getModel("dealerModel").setProperty("/Header/EquiModel", "");

          this.getModel("dealerModel").refresh();

          this._oSoldToPartnerDialog.close();

          // Adres listesini güncelle
          var sProcessType = this.oDataView.Header.ProcessType;
          this._fetchSoldToPartnerAddressList(oData.Partner, sProcessType);

          // İrtibat Kişisi listesini güncelle
          this._getContactPersonList(oData.Partner);

          // Segment listesini güncelle
          this._getSegmentList();

          // Ekipman Seri No listesini güncelle
          this._getEquiSernrList();

          // Partner Fct listesini (PARTNER_FCT) güncelle
          this._getPartnerFctList();
        },

        /**
         * Handler for search in Sold To Partner dialog
         * @param {sap.ui.base.Event} oEvent - The search event
         * @public
         */
        onSoldToPartnerSearch: function (oEvent) {
          var that = this;
          var sValue = oEvent.getParameter("query") || "";

          var sProcessType = this.oDataView.Header.ProcessType;
          var sDealerId = this.oDataView.Header.Zzfld000093;

          // Fetch new data from ABAP with search query
          this._fetchSoldToPartnerList(sProcessType, sDealerId, sValue).then(function (aSoldToPartners) {
            var oJsonModel = new JSONModel(aSoldToPartners);
            that._oSoldToPartnerDialog.setModel(oJsonModel, "SoldToPartners");
          });
        },

        /**
         * Handler for cancel button in Sold To Partner dialog
         * @public
         */
        onSoldToPartnerCancel: function () {
          if (this._oSoldToPartnerDialog) {
            this._oSoldToPartnerDialog.close();
          }
        },

        /**
         * Sipariş verenin adreslerini GenericVH servisi üzerinden çeker
         * @param {string} sSoldToPartner - Sipariş Veren No
         * @param {string} sProcessType - Process Type
         * @returns {Promise} Adres Listesi
         * @private
         */
        _fetchSoldToPartnerAddressList: function (sSoldToPartner, sProcessType) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sSoldToPartner) {
              GeneralFilters.push(new Filter("BP_NUMBER", FilterOperator.EQ, sSoldToPartner));
            }

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "SOLD_TO_PARTY_ADDR",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            sap.ui.core.BusyIndicator.show();

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                sap.ui.core.BusyIndicator.hide();
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aAddresses = oParsed.SOLD_TO_PARTY_ADDR || [];

                    // Modeli güncelle
                    var oAddressModel = new JSONModel(aAddresses);
                    that.getView().setModel(oAddressModel, "SoldToPartyAddresses");

                    resolve(aAddresses);
                  } else {
                    that.getView().setModel(new JSONModel([]), "SoldToPartyAddresses");
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error: ", e);
                  that.getView().setModel(new JSONModel([]), "SoldToPartyAddresses");
                  resolve([]);
                }
              },
              error: function (oError) {
                sap.ui.core.BusyIndicator.hide();
                console.error("Adres listesi çekilemedi", oError);
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches CONP_PARTNER (Contact Person) list from genericvh based on SOLD_TO_PARTNER
         * @param {string} sSoldToPartner - The Sold To Partner to filter by
         * @private
         * @returns {Promise} Promise that resolves when data is loaded
         */
        _getContactPersonList: function (sSoldToPartner) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          // Build filter - will send request even if SoldToPartner is empty
          var GeneralFilters = [];
          if (sSoldToPartner) {
            GeneralFilters.push(
              new Filter("SOLD_TO_PARTY", FilterOperator.EQ, sSoldToPartner)
            );
          }

          if (sGuid) {
            GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
          }
          if (sProcessType) {
            GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
          }
          if (sDealerId) {
            GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
          }

          var oInputJSON = {
            generalFilter: GeneralFilters,
            fieldNames: [
              {
                name: "CONTACT_PERSON",
              },
            ],
          };

          aReadFilters.push(
            new Filter(
              "Input",
              FilterOperator.EQ,
              JSON.stringify(oInputJSON)
            )
          );

          return new Promise(function (resolve, reject) {
            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aContactPersons = oParsed.CONTACT_PERSON || [];

                    // Map to Key/Value format if needed
                    // The response may have Partner/Name1/Name2 or Key/Value structure
                    var aMappedList = aContactPersons.map(function (item) {
                      // If item has Key/Value (uppercase from ABAP), use them
                      if (item.KEY !== undefined) {
                        // Normalize Key to 10 characters with leading zeros to match ConpPartner format
                        var sKey = item.KEY.toString().padStart(10, '0');
                        return {
                          Key: sKey,
                          Value: item.VALUE || item.KEY
                        };
                      }
                      // If item already has Key/Value (standard), use them
                      if (item.Key !== undefined) {
                        // Normalize Key to 10 characters with leading zeros to match ConpPartner format
                        var sKey = item.Key.toString().padStart(10, '0');
                        return {
                          Key: sKey,
                          Value: item.Value || item.Key
                        };
                      }
                      // If item has Partner field (common in CONP_PARTNER response), map it
                      if (item.Partner !== undefined) {
                        var sFullName = (item.Name1 || "") + (item.Name2 ? " " + item.Name2 : "");
                        // Normalize Key to 10 characters with leading zeros to match ConpPartner format
                        var sKey = item.Partner.toString().padStart(10, '0');
                        return {
                          Key: sKey,
                          Value: sFullName.trim() || item.Partner
                        };
                      }
                      // Fallback: return item as is
                      return item;
                    });

                    that.oDataView.ContactPersonList = aMappedList;
                    var oDealerModel = that.getModel("dealerModel");
                    if (oDealerModel) {
                      oDealerModel.setProperty("/ContactPersonList", aMappedList);
                    }
                  } else {
                    that.oDataView.ContactPersonList = [];
                    that.getModel("dealerModel").setProperty("/ContactPersonList", []);
                  }
                  resolve();
                } catch (e) {
                  console.error("Contact Person JSON Parse Error: ", e);
                  resolve();
                }
              },
              error: function (oError) {
                console.error("Contact Person fetch error: ", oError);
                resolve();
              },
            });
          });
        },

        /* =========================================================== */
        /* Partners (İlgili Kişiler/Organizasyonlar)                    */
        /* =========================================================== */

        /**
         * Fetches Partner Function list from GenericVH (PARTNER_FCT)
         * Sends PROCESS_TYPE + standard context fields (dealer/sold-to/guid).
         * @public
         */
        _getPartnerFctList: function () {
          var oOptionsModel = this.getView().getModel("optionsModel");
          if (!oOptionsModel) {
            return;
          }

          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";
          var sSoldToPartner = this.oDataView.Header ? this.oDataView.Header.SoldToPartner : "";
          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";

          this._fetchPartnerFctList(sProcessType, sDealerId, sSoldToPartner, sGuid)
            .then(function (aList) {
              oOptionsModel.setProperty("/PartnerFctList", aList || []);
            })
            .catch(function (oError) {
              console.error("PartnerFct fetch error:", oError);
              oOptionsModel.setProperty("/PartnerFctList", []);
            });
        },

        /**
         * @private
         * @returns {Promise<Array>} partner function list (Key/Value/Type)
         */
        _fetchPartnerFctList: function (sProcessType, sDealerId, sSoldToPartner, sGuid) {
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sDealerId) {
              // send both keys (some GenericVH variants expect DEALER_ID, some ZZFLD000093)
              GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }
            if (sSoldToPartner) {
              // send both keys to be compatible with existing backend patterns
              GeneralFilters.push(new Filter("SOLD_TO_PARTNER", FilterOperator.EQ, sSoldToPartner));
              GeneralFilters.push(new Filter("SOLD_TO_PARTY", FilterOperator.EQ, sSoldToPartner));
            }
            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "PARTNER_FCT",
                },
              ],
            };

            aReadFilters.push(new Filter("Input", FilterOperator.EQ, JSON.stringify(oInputJSON)));

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  var oParsed = JSON.parse((oData.results && oData.results[0] && oData.results[0].Output) || "{}");
                  var aList = oParsed.PARTNER_FCT || [];
                  aList = aList.filter(function (x) { return x && x.Key; });
                  resolve(aList);
                } catch (e) {
                  console.error("PartnerFct JSON Parse Error:", e);
                  resolve([]);
                }
              },
              error: function (oError) {
                reject(oError);
              },
            });
          });
        },

        /**
         * Handler for PartnerFct ComboBox change (clears dependent fields).
         */
        onPartnerFctChange: function (oEvent) {
          var oCtx = oEvent.getSource().getBindingContext("dealerModel");
          if (!oCtx) {
            return;
          }

          var sPath = oCtx.getPath();
          this.getModel("dealerModel").setProperty(sPath + "/PartnerNo", "");
          this.getModel("dealerModel").setProperty(sPath + "/DescriptionName", "");
          this.getModel("dealerModel").setProperty(sPath + "/Address", "");
          this.getModel("dealerModel").setProperty(sPath + "/AddrNr", "");

          this.oDataView.PartnerList = this.getModel("dealerModel").getProperty("/PartnerList") || [];
        },

        /**
         * Adds a new empty partner row.
         */
        onPressAddPartner: function () {
          var aPartners = this.oDataView.PartnerList || [];
          var sGuid = (this.oDataView.Header && this.oDataView.Header.Guid) ? this.oDataView.Header.Guid : "";
          aPartners.unshift({
            Guid: sGuid,
            PartnerFct: "",
            PartnerNo: "",
            DescriptionName: "",
            Address: "",
            AddrNr: ""
          });

          this.oDataView.PartnerList = aPartners;
          this.getModel("dealerModel").setProperty("/PartnerList", aPartners);
        },

        /**
         * Deletes selected partner rows from the partners table.
         */
        onPressDeletePartner: function () {
          var oTable = this.byId("idQuotationPartnersTable");
          if (!oTable) {
            oTable = sap.ui.getCore().byId("idQuotationPartnersTable");
          }

          if (!oTable) {
            MessageBox.error(this.getResourceBundle().getText("errorText"));
            return;
          }

          var aSelectedItems = oTable.getSelectedItems();
          if (aSelectedItems.length === 0) {
            MessageToast.show(this.getResourceBundle().getText("kayitSeciniz"));
            return;
          }

          var aPartners = this.oDataView.PartnerList || [];
          var aIndicesToRemove = [];
          aSelectedItems.forEach(function (oSelectedItem) {
            var oContext = oSelectedItem.getBindingContext("dealerModel");
            if (oContext) {
              var sPath = oContext.getPath();
              var iIndex = parseInt(sPath.split("/").pop(), 10);
              aIndicesToRemove.push(iIndex);
            }
          });

          aIndicesToRemove.sort(function (a, b) { return b - a; });
          aIndicesToRemove.forEach(function (iIndex) {
            aPartners.splice(iIndex, 1);
          });

          this.oDataView.PartnerList = aPartners;
          this.getModel("dealerModel").setProperty("/PartnerList", aPartners);
          oTable.removeSelections(true);
        },

        /**
         * Opens Bupa (BP/EMP) search help for partner row "Ad" field.
         */
        onSearchHelpBupa: function (oEvent) {
          var that = this;
          var oView = this.getView();
          var oOptionsModel = oView.getModel("optionsModel");

          var oCtx = oEvent.getSource().getBindingContext("dealerModel");
          if (!oCtx) {
            return;
          }
          var sRowPath = oCtx.getPath(); // /PartnerList/0
          var oRow = oCtx.getObject() || {};

          if (!oRow.PartnerFct) {
            MessageToast.show(this.getResourceBundle().getText("partnersSelectPartnerFctFirst"));
            return;
          }

          var aPartnerFct = oOptionsModel.getProperty("/PartnerFctList") || [];
          var sType = "BP";
          var oFct = aPartnerFct.find(function (x) { return x && x.Key === oRow.PartnerFct; });
          if (oFct && oFct.Type) {
            sType = oFct.Type;
          }

          var oBundle = this.getResourceBundle();
          var oBupa = {
            Path: sRowPath,
            Title: oBundle.getText("bupaSHTitle" + sType),
            Type: sType,
            Filters: {
              Partner: new Filter("Partner", FilterOperator.EQ, ""),
              McName2: new Filter("McName2", FilterOperator.EQ, ""),
              McName1: new Filter("McName1", FilterOperator.EQ, ""),
              Username: new Filter("Username", FilterOperator.EQ, ""),
              Pernr: new Filter("Pernr", FilterOperator.EQ, ""),
              NameOrg: new Filter("NameOrg", FilterOperator.EQ, "")
            }
          };
          oOptionsModel.setProperty("/Bupa", oBupa);

          // Lazy-load dialog
          if (!this._oBupaSHDialog) {
            sap.ui.core.Fragment.load({
              id: oView.getId(),
              name: "com.borusan.ascSpQuotation.fragments.BupaSHDialog",
              controller: this
            }).then(function (oDialog) {
              that._oBupaSHDialog = oDialog;
              oView.addDependent(that._oBupaSHDialog);
              that.handleBupaSearch();
            });
          } else {
            this.handleBupaSearch();
          }
        },

        fireBupaFilterBarSearch: function (oEvent) {
          try {
            oEvent.getSource().getParent().getParent().getParent().search();
          } catch (e) {
            // no-op
          }
        },

        /**
         * Fetch list for Bupa dialog from GenericVH (BP/EMP) with context filters.
         */
        handleBupaSearch: function () {
          var oOptionsModel = this.getView().getModel("optionsModel");
          var oBupa = oOptionsModel.getProperty("/Bupa") || {};
          var sType = oBupa.Type || "BP";

          // Build search filters (skip empties)
          var aFilters = [];
          if (oBupa.Filters) {
            Object.keys(oBupa.Filters).forEach(function (k) {
              var f = oBupa.Filters[k];
              if (f && f.oValue1) {
                aFilters.push(f);
              }
            });
          }

          // Standard context fields
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";
          var sSoldToPartner = this.oDataView.Header ? this.oDataView.Header.SoldToPartner : "";
          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";

          // Partner function context from selected row
          var sPartnerFct = "";
          if (oBupa.Path) {
            sPartnerFct = this.getModel("dealerModel").getProperty(oBupa.Path + "/PartnerFct") || "";
          }

          var GeneralFilters = [];
          if (sProcessType) {
            GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
          }
          if (sDealerId) {
            GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
            GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
          }
          if (sSoldToPartner) {
            GeneralFilters.push(new Filter("SOLD_TO_PARTNER", FilterOperator.EQ, sSoldToPartner));
            GeneralFilters.push(new Filter("SOLD_TO_PARTY", FilterOperator.EQ, sSoldToPartner));
          }
          if (sGuid) {
            GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
          }
          if (sPartnerFct) {
            GeneralFilters.push(new Filter("PARTNER_FCT", FilterOperator.EQ, sPartnerFct));
          }

          var oInputJSON = {
            generalFilter: GeneralFilters,
            fieldNames: [
              {
                name: sType,
                filter: aFilters
              }
            ]
          };

          oOptionsModel.setProperty("/dialogBusy", true);
          this.getOwnerComponent().getModel().read("/GenericVHSet", {
            filters: [new Filter("Input", FilterOperator.EQ, JSON.stringify(oInputJSON))],
            success: function (oData) {
              try {
                var oParsed = JSON.parse((oData.results && oData.results[0] && oData.results[0].Output) || "{}");
                var aPartners = oParsed[sType] || [];

                // Helper to normalize partner data fields
                aPartners.forEach(function (item) {
                  // Ensure BpNumber is populated (Backend may return 'Partner')
                  if (!item.BpNumber && item.Partner) {
                    item.BpNumber = item.Partner;
                  }
                  // Map Name1/Name2 to Firstname/Lastname if they are empty and it implies a person? 
                  // Keeping it simple for now as per user request to fix the dialog display.
                });

                oOptionsModel.setProperty("/Partners", aPartners);
              } catch (e) {
                console.error("Bupa JSON Parse Error:", e);
                oOptionsModel.setProperty("/Partners", []);
              }
              oOptionsModel.setProperty("/dialogBusy", false);
            },
            error: function (oError) {
              console.error("Bupa fetch error:", oError);
              oOptionsModel.setProperty("/Partners", []);
              oOptionsModel.setProperty("/dialogBusy", false);
            }
          });

          if (this._oBupaSHDialog) {
            this._oBupaSHDialog.open();
          }
        },

        /**
         * Handles selection from Bupa dialog and writes values into the current partner row.
         */
        handleBupaSelect: function (oEvent) {
          var oOptionsModel = this.getView().getModel("optionsModel");
          var oBupa = oOptionsModel.getProperty("/Bupa") || {};
          var sType = oBupa.Type || "BP";

          var oCtx = oEvent.getSource().getBindingContext("optionsModel");
          if (!oCtx) {
            return;
          }
          var oSelected = oCtx.getObject() || {};

          if (!oBupa.Path) {
            return;
          }

          // PartnerNo
          var sPartnerNo = oSelected.BpNumber || oSelected.Partner || "";

          // DescriptionName
          var sDesc = "";
          if (sType === "EMP") {
            sDesc = oSelected.Fullname || (oSelected.Firstname || "") + (oSelected.Lastname ? " " + oSelected.Lastname : "");
          } else {
            sDesc = oSelected.Name1 || oSelected.Fullname || (oSelected.Firstname || "") + (oSelected.Lastname ? " " + oSelected.Lastname : "");
          }
          sDesc = (sDesc || "").trim();

          // Address (best-effort)
          var sAddress = oSelected.Address || oSelected.AddressShort || "";

          this.getModel("dealerModel").setProperty(oBupa.Path + "/PartnerNo", sPartnerNo);
          this.getModel("dealerModel").setProperty(oBupa.Path + "/DescriptionName", sDesc);
          this.getModel("dealerModel").setProperty(oBupa.Path + "/Address", sAddress);
          this.getModel("dealerModel").setProperty(oBupa.Path + "/AddrNr", "");

          // Keep Guid in sync (if available)
          var sGuid = (this.oDataView.Header && this.oDataView.Header.Guid) ? this.oDataView.Header.Guid : "";
          if (sGuid) {
            this.getModel("dealerModel").setProperty(oBupa.Path + "/Guid", sGuid);
          }

          this.oDataView.PartnerList = this.getModel("dealerModel").getProperty("/PartnerList") || [];

          if (this._oBupaSHDialog) {
            this._oBupaSHDialog.close();
          }
        },

        handleBupaSHClose: function () {
          if (this._oBupaSHDialog) {
            this._oBupaSHDialog.close();
          }
        },


        /**
         * Handler for Add Item button press.
         * Adds a new empty item row to the items table.
         */
        onAddButtonPress: function () {
          var aItems = this.oDataView.Items || [];
          var sNextItemNo = this._getNextItemNo(aItems);
          var sCurrency = this.oDataView.Header.Currency || "";

          var oNewItem = {
            Guid: "",
            ItemNo: sNextItemNo,
            ParentItemNo: "",
            ProductId: "",
            ProductDesc: "",
            Quantity: 1,
            Unit: "",
            UnitDesc: "",
            NetPrice: 0,
            NetValue: 0,
            Currency: sCurrency,
            DiscPercent: 0,
            TaxAmount: 0,
            GrossValue: 0,
            GrossWeight: 0,
            WeightUnit: "",
            BatchId: "",
            PromoCode: "",
            ErrorFlag: false,
            PurchType1: "",
            PurchType2: "",
            FreightValue: 0,
            NetValueMan: 0
          };

          aItems.push(oNewItem);
          this.oDataView.Items = aItems;
          this.getModel("dealerModel").setProperty("/Items", aItems);
        },

        /**
         * Handler for Delete Item button press.
         * Deletes selected items from the items table.
         */
        onDeleteButtonPress: function () {
          var oTable = this.byId("idQuotationItemsTable");
          if (!oTable) {
            oTable = sap.ui.getCore().byId("idQuotationItemsTable");
          }

          if (!oTable) {
            MessageBox.error(this.getResourceBundle().getText("errorText"));
            return;
          }

          var aSelectedItems = oTable.getSelectedItems();
          if (aSelectedItems.length === 0) {
            MessageToast.show(this.getResourceBundle().getText("kayitSeciniz"));
            return;
          }

          var that = this;
          var aItems = this.oDataView.Items || [];

          // Get indices of selected items to remove (in reverse order to avoid index shifting)
          var aIndicesToRemove = [];
          aSelectedItems.forEach(function (oSelectedItem) {
            var oContext = oSelectedItem.getBindingContext("dealerModel");
            if (oContext) {
              var sPath = oContext.getPath();
              var iIndex = parseInt(sPath.split("/").pop(), 10);
              aIndicesToRemove.push(iIndex);
            }
          });

          // Sort in descending order and remove
          aIndicesToRemove.sort(function (a, b) { return b - a; });
          aIndicesToRemove.forEach(function (iIndex) {
            aItems.splice(iIndex, 1);
          });

          this.oDataView.Items = aItems;
          this.getModel("dealerModel").setProperty("/Items", aItems);
          oTable.removeSelections(true);
        },

        /**
         * Handler for Item row press.
         * Can be used to open item detail dialog or perform other actions.
         * @param {sap.ui.base.Event} oEvent - The press event
         */
        onItemPress: function (oEvent) {
          // Currently no action - can be extended for item detail popup
          var oContext = oEvent.getSource().getBindingContext("dealerModel");
          if (oContext) {
            var oItemData = oContext.getObject();
            console.log("Item pressed:", oItemData);
          }
        },

        /**
         * Handler for calculating total price when Quantity or NetPrice changes.
         * @param {sap.ui.base.Event} oEvent - The change event
         */
        onCalculateTotalPrice: function (oEvent) {
          var oContext = oEvent.getSource().getBindingContext("dealerModel");
          if (oContext) {
            var oItem = oContext.getObject();
            var fQuantity = parseFloat(oItem.Quantity) || 0;
            var fNetPrice = parseFloat(oItem.NetPrice) || 0;
            var fDiscPercent = parseFloat(oItem.DiscPercent) || 0;

            // Calculate Net Value: Quantity * NetPrice * (1 - DiscPercent/100)
            var fNetValue = fQuantity * fNetPrice * (1 - fDiscPercent / 100);

            var sPath = oContext.getPath();
            this.getModel("dealerModel").setProperty(sPath + "/NetValue", fNetValue);
          }
        },

        /**
         * Helper function to get the next item number.
         * @param {Array} aItems - Current items array
         * @returns {string} - Next item number without leading zeros
         * @private 
         */
        _getNextItemNo: function (aItems) {
          var iMaxNo = 0;
          aItems.forEach(function (oItem) {
            var iNo = parseInt(oItem.ItemNo, 10) || 0;
            if (iNo > iMaxNo) {
              iMaxNo = iNo;
            }
          });
          var iNextNo = iMaxNo + 1000;
          return String(iNextNo);
        },

        /**
         * Handler for product suggestion.
         * Can be extended to fetch product suggestions from service.
         * @param {sap.ui.base.Event} oEvent - The suggest event
         */
        handleProductSuggest: function (oEvent) {
          // TODO: Implement product suggestion from GenericVH service
          var sTerm = oEvent.getParameter("suggestValue");
          console.log("Product suggest term:", sTerm);
        },

        /* =========================================================== */
        /* ProductId (Parça No) Value Help Functions                   */
        /* =========================================================== */

        /**
         * Stores the current item context for product selection
         * @private
         */
        _oCurrentProductItemContext: null,

        /**
         * Opens the Product value help dialog
         * @param {sap.ui.base.Event} oEvent - The value help request event
         * @public
         */
        onProductIdValueHelpRequest: function (oEvent) {
          var that = this;
          var oView = this.getView();
          var oSource = oEvent.getSource();

          // Store the context of the current item row
          this._oCurrentProductItemContext = oSource.getBindingContext("dealerModel");

          // Get the current value from the input field to use as initial search query
          var sCurrentValue = oSource.getValue() || "";
          this._sProductSearchTerm = sCurrentValue; // Store for later use

          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          // Fetch products with the current value as search query if available
          this._fetchProductList(sProcessType, sDealerId, sCurrentValue).then(function (aProducts) {
            if (!that._oProductDialog) {
              sap.ui.core.Fragment.load({
                id: oView.getId(),
                name: "com.borusan.ascSpQuotation.view.ProductDialog",
                controller: that
              }).then(function (oDialog) {
                that._oProductDialog = oDialog;
                oView.addDependent(that._oProductDialog);

                var oJsonModel = new JSONModel(aProducts);
                that._oProductDialog.setModel(oJsonModel, "ProductList");

                // Set the search field value to the current input value
                var oSearchField = sap.ui.core.Fragment.byId(oView.getId(), "productSearchField");
                if (oSearchField && sCurrentValue) {
                  oSearchField.setValue(sCurrentValue);
                }

                that._oProductDialog.open();
              });
            } else {
              var oJsonModel = new JSONModel(aProducts);
              that._oProductDialog.setModel(oJsonModel, "ProductList");

              // Set the search field value to the current input value
              var oSearchField = sap.ui.core.Fragment.byId(oView.getId(), "productSearchField");
              if (oSearchField) {
                oSearchField.setValue(sCurrentValue);
              }

              that._oProductDialog.open();
            }
          });
        },

        /**
         * Fetches Product list from GenericVH using ORDERED_PROD
         * @param {string} sProcessType - Process type
         * @param {string} sDealerId - Dealer ID
         * @param {string} sSearchQuery - Optional search query
         * @returns {Promise} Promise resolving to array of products
         * @private
         */
        _fetchProductList: function (sProcessType, sDealerId, sSearchQuery) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [],
            that = this;

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            if (sDealerId) {
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }

            // Add search query filter if provided
            if (sSearchQuery) {
              GeneralFilters.push(new Filter("PRODUCT_ID", FilterOperator.Contains, sSearchQuery));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ORDERED_PROD",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            BusyIndicator.show();

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                BusyIndicator.hide();
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aProducts = oParsed.ORDERED_PROD || [];
                    // Filter out empty objects
                    aProducts = aProducts.filter(function (item) {
                      return item && item.Key;
                    });
                    resolve(aProducts);
                  } else {
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (ProductList): ", e);
                  resolve([]);
                }
              },
              error: function (oError) {
                BusyIndicator.hide();
                console.error("Error fetching Product list:", oError);
                reject(oError);
              },
            });
          });
        },

        /**
         * Handler for Product item selection from dialog
         * @param {sap.ui.base.Event} oEvent - The selection change event
         * @public
         */
        onProductItemSelect: function (oEvent) {
          var that = this;
          var oSelectedItem = oEvent.getParameter("listItem");

          if (!oSelectedItem) {
            return;
          }

          var oCtx = oSelectedItem.getBindingContext("ProductList");
          var oData = oCtx.getObject();

          // Update the current item row with selected product
          if (this._oCurrentProductItemContext) {
            var sPath = this._oCurrentProductItemContext.getPath();
            this.getModel("dealerModel").setProperty(sPath + "/ProductId", oData.Key);
            this.getModel("dealerModel").setProperty(sPath + "/ProductDesc", oData.Value || "");

            // Fetch Unit from EXT_VH service
            // Fetch Unit list from GenericVH service
            var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
            var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";
            this._getUnitList(oData.Key).then(function (aUnits) {
              if (aUnits && aUnits.length > 0) {
                var oUnit = aUnits[0];
                console.log("Found unit for product " + oData.Key + ":", oUnit);
                that.getModel("dealerModel").setProperty(sPath + "/Unit", oUnit.Key || "");
                that.getModel("dealerModel").setProperty(sPath + "/UnitDesc", oUnit.Value || "");
              } else {
                that.getModel("dealerModel").setProperty(sPath + "/Unit", "");
                that.getModel("dealerModel").setProperty(sPath + "/UnitDesc", "");
              }
            });
          }

          this._oProductDialog.close();
        },

        /**
         * Handler for search in Product dialog
         * @param {sap.ui.base.Event} oEvent - The search event
         * @public
         */
        onProductSearch: function (oEvent) {
          var that = this;
          var sValue = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";

          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          // Fetch new data from ABAP with search query
          this._fetchProductList(sProcessType, sDealerId, sValue).then(function (aProducts) {
            var oJsonModel = new JSONModel(aProducts);
            that._oProductDialog.setModel(oJsonModel, "ProductList");
          });
        },

        /**
         * Handler for cancel button in Product dialog
         * @public
         */
        onProductDialogCancel: function () {
          if (this._oProductDialog) {
            this._oProductDialog.close();
          }
        },

        /**
         * Handler for ProductId change event.
         * When user manually types a ProductId, fetch product details from service.
         * @param {sap.ui.base.Event} oEvent - The change event
         * @public
         */
        onProductIdChange: function (oEvent) {
          var that = this;
          var oSource = oEvent.getSource();
          var sProductId = oEvent.getParameter("value") || oSource.getValue();

          if (!sProductId || sProductId.trim() === "") {
            // Clear ProductDesc and Unit if ProductId is empty
            var oContext = oSource.getBindingContext("dealerModel");
            if (oContext) {
              var sPath = oContext.getPath();
              this.getModel("dealerModel").setProperty(sPath + "/ProductDesc", "");
              this.getModel("dealerModel").setProperty(sPath + "/Unit", "");
              this.getModel("dealerModel").setProperty(sPath + "/UnitDesc", "");
            }
            return;
          }

          var oContext = oSource.getBindingContext("dealerModel");
          if (!oContext) {
            return;
          }

          var sPath = oContext.getPath();
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";
          var sProductIdTrimmed = sProductId.trim();

          // Fetch product details from GenericVH service
          this._fetchProductById(sProcessType, sDealerId, sProductIdTrimmed).then(function (oProduct) {
            if (oProduct && oProduct.Value) {
              that.getModel("dealerModel").setProperty(sPath + "/ProductDesc", oProduct.Value);
            } else {
              // Product not found, keep ProductId but clear ProductDesc
              that.getModel("dealerModel").setProperty(sPath + "/ProductDesc", "");
            }
          }).catch(function (oError) {
            console.error("Error fetching product details:", oError);
            that.getModel("dealerModel").setProperty(sPath + "/ProductDesc", "");
          });

          // Fetch Unit from EXT_VH service
          // Fetch Unit list from GenericVH service
          this._getUnitList(sProductIdTrimmed).then(function (aUnits) {
            if (aUnits && aUnits.length > 0) {
              var oUnit = aUnits[0];
              that.getModel("dealerModel").setProperty(sPath + "/Unit", oUnit.Key || "");
              that.getModel("dealerModel").setProperty(sPath + "/UnitDesc", oUnit.Value || "");
            } else {
              that.getModel("dealerModel").setProperty(sPath + "/Unit", "");
              that.getModel("dealerModel").setProperty(sPath + "/UnitDesc", "");
            }
          }).catch(function (oError) {
            console.error("Error fetching unit list:", oError);
            that.getModel("dealerModel").setProperty(sPath + "/Unit", "");
            that.getModel("dealerModel").setProperty(sPath + "/UnitDesc", "");
          });
        },

        /**
         * Fetches a single product by ID from GenericVH using ORDERED_PROD
         * @param {string} sProcessType - Process type
         * @param {string} sDealerId - Dealer ID
         * @param {string} sProductId - Product ID to search for
         * @returns {Promise} Promise resolving to product object or null
         * @private
         */
        _fetchProductById: function (sProcessType, sDealerId, sProductId) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [];

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            if (sDealerId) {
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }

            // Add product ID as search filter
            if (sProductId) {
              GeneralFilters.push(new Filter("PRODUCT_ID", FilterOperator.EQ, sProductId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "ORDERED_PROD",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aProducts = oParsed.ORDERED_PROD || [];

                    // Find the product with matching Key
                    var oFoundProduct = aProducts.find(function (item) {
                      return item && item.Key === sProductId;
                    });

                    resolve(oFoundProduct || null);
                  } else {
                    resolve(null);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (ProductById): ", e);
                  resolve(null);
                }
              },
              error: function (oError) {
                console.error("Error fetching Product by ID:", oError);
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the product Unit from GenericVH using EXT_VH
         * @param {string} sProcessType - Process type
         * @param {string} sDealerId - Dealer ID
         * @param {string} sProductId - Product ID
         * @returns {Promise} Promise resolving to unit string
         * @private
         */
        _fetchProductUnit: function (sProcessType, sDealerId, sProductId) {
          var oDataModel = this.getOwnerComponent().getModel(),
            aReadFilters = [];

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            if (sDealerId) {
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }

            if (sProductId) {
              GeneralFilters.push(new Filter("PRODUCT_ID", FilterOperator.EQ, sProductId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "UNIT",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aExtVH = oParsed.UNIT || [];

                    // Return the Unit object from the first matching item
                    if (aExtVH.length > 0 && aExtVH[0]) {
                      resolve({
                        Key: aExtVH[0].Key || "",
                        Value: aExtVH[0].Value || aExtVH[0].Key || ""
                      });
                    } else {
                      resolve({ Key: "", Value: "" });
                    }
                  } else {
                    resolve({ Key: "", Value: "" });
                  }
                } catch (e) {
                  console.error("JSON Parse Error (EXT_VH): ", e);
                  resolve({ Key: "", Value: "" });
                }
              },
              error: function (oError) {
                console.error("Error fetching Product Unit:", oError);
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the PurchType1 (CAT Belçika / Non CAT) list from GenericVH service.
         * Parameters: GUID, PROCESS_TYPE, DEALER_ID
         * @private
         */
        _getPurchType1List: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sDealerId) {
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "PURCH_TYPE1", // CAT Belçika / Non CAT
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aPurchType1 = oParsed.PURCH_TYPE1 || [];

                    that.oPurchType1List = aPurchType1.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    // Update optionsModel if exists
                    var oOptionsModel = that.getView().getModel("optionsModel");
                    if (oOptionsModel) {
                      oOptionsModel.setProperty("/PurchType1List", that.oPurchType1List);
                    }
                    resolve(aPurchType1);
                  } else {
                    that.oPurchType1List = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (PurchType1): ", e);
                  that.oPurchType1List = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching PurchType1 list:", oError);
                that.oPurchType1List = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches the PurchType2 (ABD - Diğer) list from GenericVH service.
         * Parameters: GUID, PROCESS_TYPE, DEALER_ID
         * @private
         */
        _getPurchType2List: function () {
          var that = this;
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];

          var sGuid = this.oDataView.Header ? this.oDataView.Header.Guid : "";
          var sProcessType = this.oDataView.Header ? this.oDataView.Header.ProcessType : "";
          var sDealerId = this.oDataView.Header ? this.oDataView.Header.Zzfld000093 : "";

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sGuid) {
              GeneralFilters.push(new Filter("GUID", FilterOperator.EQ, sGuid));
            }
            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }
            if (sDealerId) {
              GeneralFilters.push(new Filter("DEALER_ID", FilterOperator.EQ, sDealerId));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "PURCH_TYPE2", // ABD - Diğer
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aPurchType2 = oParsed.PURCH_TYPE2 || [];

                    that.oPurchType2List = aPurchType2.map(function (item) {
                      return {
                        Key: item.Key,
                        Value: item.Value || item.Key
                      };
                    });

                    // Update optionsModel if exists
                    var oOptionsModel = that.getView().getModel("optionsModel");
                    if (oOptionsModel) {
                      oOptionsModel.setProperty("/PurchType2List", that.oPurchType2List);
                    }
                    resolve(aPurchType2);
                  } else {
                    that.oPurchType2List = [];
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (PurchType2): ", e);
                  that.oPurchType2List = [];
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching PurchType2 list:", oError);
                that.oPurchType2List = [];
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches Sold To Partner list from GenericVH
         * @param {string} sProcessType - Process Type
         * @param {string} sDealerId - Dealer ID
         * @param {string} sSearchQuery - Optional search query
         * @returns {Promise<Array>} Promise resolving to array of partners
         * @private
         */
        _fetchSoldToPartnerList: function (sProcessType, sDealerId, sSearchQuery) {
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];
          var that = this;

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            if (sDealerId) {
              GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
            }

            if (sSearchQuery) {
              GeneralFilters.push(new Filter("SEARCH_QUERY", FilterOperator.Contains, sSearchQuery));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "SOLD_TO_PARTNER",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aPartners = oParsed.SOLD_TO_PARTNER || [];

                    // Filter out empty objects
                    aPartners = aPartners.filter(function (item) {
                      return item && item.Partner;
                    });

                    resolve(aPartners);
                  } else {
                    resolve([]);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (SoldToPartner): ", e);
                  resolve([]);
                }
              },
              error: function (oError) {
                console.error("Error fetching SoldToPartner list:", oError);
                reject(oError);
              },
            });
          });
        },

        /**
         * Fetches dealer name from GenericVH based on dealer ID
         * @param {string} sProcessType - Process Type
         * @param {string} sDealerId - Dealer ID
         * @returns {Promise<string>} Promise resolving to dealer name
         * @private
         */
        _fetchDealerName: function (sProcessType, sDealerId) {
          var oDataModel = this.getOwnerComponent().getModel();
          var aReadFilters = [];
          var that = this;

          return new Promise(function (resolve, reject) {
            var GeneralFilters = [];

            if (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            }

            var oInputJSON = {
              generalFilter: GeneralFilters,
              fieldNames: [
                {
                  name: "DEALER_ID",
                },
              ],
            };

            aReadFilters.push(
              new Filter(
                "Input",
                FilterOperator.EQ,
                JSON.stringify(oInputJSON)
              )
            );

            oDataModel.read("/GenericVHSet", {
              filters: aReadFilters,
              success: function (oData) {
                try {
                  if (oData.results && oData.results.length > 0) {
                    var sOutput = oData.results[0].Output;
                    var oParsed = JSON.parse(sOutput);
                    var aDealers = oParsed.DEALER_ID || [];

                    // Find the matching dealer
                    var oDealer = aDealers.find(function (item) {
                      return item && item.Key === sDealerId;
                    });

                    if (oDealer && oDealer.Value) {
                      resolve(oDealer.Value);
                    } else {
                      console.log("Dealer not found, using dealer ID as fallback");
                      resolve(sDealerId);
                    }
                  } else {
                    resolve(sDealerId);
                  }
                } catch (e) {
                  console.error("JSON Parse Error (Dealer Name): ", e);
                  resolve(sDealerId);
                }
              },
              error: function (oError) {
                console.error("Error fetching dealer name:", oError);
                reject(oError);
              },
            });
          });
        },

        /**
         * Exports the items table data to an Excel file.
         * @public
         */
        onButtonExportPress: function () {
          var oTable = sap.ui.core.Fragment.byId(this.getView().getId(), "idQuotationItemsTable");
          if (!oTable) {
            // Fallback if table ID is different or not found via Fragment.byId
            oTable = this.byId("idQuotationItemsTable");
          }

          // If still not found, try to find by ID directly (depending on how fragment was loaded)
          if (!oTable) {
            oTable = sap.ui.getCore().byId("idQuotationItemsTable");
          }

          if (!oTable) {
            console.error("Table not found for export");
            return;
          }

          var oRowBinding = oTable.getBinding("items");
          var aCols = this._createItemsColumnConfig();

          // Get data directly from the model for JSON bindings
          var oModel = oRowBinding.getModel();
          var sPath = oRowBinding.getPath();
          var aData = oModel ? oModel.getProperty(sPath) : [];

          var sFileName = "Kalemler.xlsx";

          var oSettings = {
            workbook: {
              columns: aCols,
              hierarchyLevel: "Level"
            },
            dataSource: aData,
            fileName: sFileName,
            worker: false
          };

          var oSheet = new Spreadsheet(oSettings);
          oSheet.build().finally(function () {
            oSheet.destroy();
          });
        },

        _createItemsColumnConfig: function () {
          var aCols = [];

          aCols.push({
            label: this.getResourceBundle().getText("itemNo"),
            property: "ItemNo",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("parentItemNo"),
            property: "ParentItemNo",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("productId"),
            property: "ProductId",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("categoryText"),
            property: "CategoryText",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("alternative"),
            property: "Alternative",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("productDesc"),
            property: "ProductDesc",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("quantity"),
            property: "Quantity",
            type: "Number",
            scale: 3,
            delimiter: true
          });

          aCols.push({
            label: this.getResourceBundle().getText("unit"),
            property: "UnitDesc",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("netPrice"),
            property: "NetPrice",
            type: "Number",
            scale: 3,
            delimiter: true
          });

          aCols.push({
            label: this.getResourceBundle().getText("itemNetValue"),
            property: "NetValue",
            type: "Number",
            scale: 3,
            delimiter: true
          });

          aCols.push({
            label: this.getResourceBundle().getText("currencyField"),
            property: "Currency",
            type: "String"
          });

          aCols.push({
            label: this.getResourceBundle().getText("discPercent"),
            property: "DiscPercent",
            type: "Number",
            scale: 3
          });

          return aCols;
        },

        /**
         * Gets the screenId parameter from model or URL hash.
         * Tries model first, then falls back to parsing URL hash if model is not ready.
         * @returns {string|null} The screenId value or null
         * @private
         */
        _getScreenId: function () {
          var sScreenId = null;

          // Try to get from model first
          try {
            var oScreenIdModel = this.getOwnerComponent().getModel("screenIdModel");
            if (oScreenIdModel) {
              sScreenId = oScreenIdModel.getProperty("/screenId");
              if (sScreenId) {
                return sScreenId;
              }
            }
          } catch (e) {
            // Model not ready, continue to URL parsing
          }

          // Fallback: Parse from URL hash
          try {
            var sHash = window.location.hash;
            if (sHash && sHash.indexOf("?") !== -1) {
              var sHashParams = sHash.substring(sHash.indexOf("?") + 1);
              var aParams = sHashParams.split("&");
              for (var i = 0; i < aParams.length; i++) {
                var aPair = aParams[i].split("=");
                if (aPair[0] === "screenId") {
                  sScreenId = decodeURIComponent(aPair[1] || "");
                  if (sScreenId) {
                    return sScreenId;
                  }
                }
              }
            }
          } catch (e) {
            console.error("Error parsing screenId from URL:", e);
          }

          return sScreenId;
        }

      }
    );
  }
);
