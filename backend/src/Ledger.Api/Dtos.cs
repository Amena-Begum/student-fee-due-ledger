namespace Ledger.Api;

public class CreateBranchReq { public string? Name { get; set; } }
public class CourseReq { public string? Name { get; set; } public decimal? Fee { get; set; } }
public class CreateProgramReq { public string? Name { get; set; } public List<CourseReq>? Courses { get; set; } }
public class PatchCourseReq { public decimal? Fee { get; set; } }
public class EnrollReq
{
    public string? Name { get; set; }
    public string? Mobile { get; set; }
    public Guid? BranchId { get; set; }
    public Guid? ProgramId { get; set; }
    public List<Guid>? CourseIds { get; set; }
    public decimal? DiscountPercent { get; set; }
}
public class PaymentReq { public Guid? BranchId { get; set; } public decimal? Amount { get; set; } public string? ReceivedAt { get; set; } }
public class ReversalReq { public string? Reason { get; set; } }

// ---- row / response shapes (settable props so Dapper maps snake_case columns) ----
public class BranchRow { public Guid Id { get; set; } public string Name { get; set; } = ""; public int Code { get; set; } }
public class CourseRow { public Guid Id { get; set; } public Guid ProgramId { get; set; } public string Name { get; set; } = ""; public long Fee { get; set; } }
public class ProgramView { public Guid Id { get; set; } public string Name { get; set; } = ""; public List<CourseView> Courses { get; set; } = new(); }
public class CourseView { public Guid Id { get; set; } public string Name { get; set; } = ""; public long Fee { get; set; } }

public class StudentRow
{
    public StudentRow Copy() => (StudentRow)MemberwiseClone();
    public Guid Id { get; set; } public string Name { get; set; } = ""; public string Mobile { get; set; } = "";
    public Guid BranchId { get; set; } public string BranchName { get; set; } = "";
    public Guid ProgramId { get; set; } public string ProgramName { get; set; } = "";
    public decimal DiscountPercent { get; set; }
    public long TotalFee { get; set; } public long TotalDiscount { get; set; } public long TotalPayable { get; set; }
    public long TotalPaid { get; set; } public long Due { get; set; }
    public DateTime EnrolledAt { get; set; }
}
public class EnrollmentCourseRow { public Guid CourseId { get; set; } public string Name { get; set; } = ""; public long Fee { get; set; } public long Discount { get; set; } public long Payable { get; set; } }
public class PaymentRow
{
    public Guid Id { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; }
    public Guid BranchId { get; set; } public string BranchName { get; set; } = "";
    public DateTime ReceivedAt { get; set; } public DateTime CreatedAt { get; set; }
    public Guid? ReversalId { get; set; } public string? ReversalReason { get; set; } public DateTime? ReversedAt { get; set; }
}
public class PaymentView
{
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public Guid? StudentId { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public long? Due { get; set; }
    public Guid Id { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; }
    public Guid BranchId { get; set; } public string BranchName { get; set; } = "";
    public DateTime ReceivedAt { get; set; } public DateTime CreatedAt { get; set; }
    public bool Reversed { get; set; }
    public ReversalView? Reversal { get; set; }
}
public class ReversalView { public Guid Id { get; set; } public string Reason { get; set; } = ""; public DateTime ReversedAt { get; set; } }
/// <summary>Student fields are exposed at the top level AND under "student", so clients can read either.</summary>
public class StudentDetail : StudentRow
{
    public StudentRow Student { get; set; } = new();
    public List<EnrollmentCourseRow> Courses { get; set; } = new();
    public List<PaymentView> Payments { get; set; } = new();
}
