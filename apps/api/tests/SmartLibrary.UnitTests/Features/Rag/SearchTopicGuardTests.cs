using FluentAssertions;
using SmartLibrary.Application.Features.Rag;

namespace SmartLibrary.UnitTests.Features.Rag;

public class SearchTopicGuardTests
{
    [Fact]
    public void JapaneseEsp_RejectsPythonAndEnglishGrammar()
    {
        const string query = "Tôi muốn tìm sách liên quan đến ngôn ngữ chuyên ngành tiếng Nhật.";
        SearchTopicGuard.Allows(query, "Python nâng cao", "Ngôn ngữ lập trình Python. Giáo trình chuyên ngành CNTT", [], ["Công nghệ thông tin"], null, null)
            .Should().BeFalse();
        SearchTopicGuard.Allows(query, "English Grammar in Use", "Ngữ pháp tiếng Anh", [], ["Ngoại ngữ"], null, null)
            .Should().BeFalse();
        SearchTopicGuard.Allows(query, "Giáo trình tiếng Nhật", "Sách học tiếng Nhật", [], ["Ngoại ngữ"], null, null)
            .Should().BeTrue();
    }

    [Fact]
    public void JapaneseIt_RequiresBothLanguageAndIt()
    {
        const string query = "Tìm sách tiếng Nhật chuyên ngành công nghệ thông tin.";
        SearchTopicGuard.Allows(query, "Minna no Nihongo", "Giáo trình tiếng Nhật sơ cấp", [], [], null, null)
            .Should().BeFalse();
        SearchTopicGuard.Allows(query, "Tiếng Nhật CNTT", "Tiếng Nhật công nghệ thông tin", [], ["CNTT"], null, null)
            .Should().BeTrue();
    }

    [Fact]
    public void PythonQuery_RequiresPython()
    {
        const string query = "Tìm sách Python nâng cao.";
        SearchTopicGuard.Allows(query, "Python nâng cao", "Python cho kỹ sư", [], [], null, null)
            .Should().BeTrue();
        SearchTopicGuard.Allows(query, "Giáo trình tiếng Nhật", "Tiếng Nhật sơ cấp", [], [], null, null)
            .Should().BeFalse();
    }

    [Fact]
    public void CSharpQuery_RecognizesAliasesAndRejectsUnrelatedBooks()
    {
        const string query = "Tôi muốn tìm hiểu về lập trình C# thì nên đọc sách nào?";

        SearchTopicGuard.Parse(query).Topics.Should().Contain("csharp");
        SearchTopicGuard.Allows(
                query,
                "C# in a Nutshell",
                "A guide to the C Sharp programming language.",
                [],
                ["Công nghệ thông tin"],
                null,
                null)
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "Algorithms (4th Edition)",
                "A general introduction to algorithms and data structures.",
                [],
                ["Công nghệ thông tin"],
                null,
                null)
            .Should().BeFalse();
        SearchTopicGuard.MatchesTopic("csharp", "Visual C-Sharp").Should().BeTrue();
    }

    [Fact]
    public void MatchLabel_DoesNotUseRawCosinePercent()
    {
        SearchTopicGuard.MatchLabel(0.78).Should().Be("Phù hợp cao");
        SearchTopicGuard.MatchLabel(0.56).Should().Be("Có liên quan");
    }

    [Fact]
    public void LanguageLearningWithoutLanguage_NeedsClarification()
    {
        var intent = SearchTopicGuard.Parse("Tìm sách ngôn ngữ chuyên ngành");
        intent.NeedsClarification.Should().BeTrue();
        intent.Language.Should().BeNull();
    }

    [Fact]
    public void EnglishLanguageLearningQuery_RecognizesLanguageAndRejectsBooksMerelyWrittenInEnglish()
    {
        const string query = "Bây giờ tôi muốn học về ngôn ngữ Anh.";
        var intent = SearchTopicGuard.Parse(query);

        intent.Language.Should().Be("english");
        intent.WantsLanguageLearning.Should().BeTrue();
        intent.NeedsClarification.Should().BeFalse();
        SearchTopicGuard.Allows(
                query,
                "English Grammar in Use",
                "Giáo trình ngữ pháp tiếng Anh cho người học.",
                ["Raymond Murphy"],
                ["Ngoại ngữ"],
                null,
                null,
                "en")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "Python nâng cao",
                "Giáo trình lập trình Python.",
                ["Bùi Việt Hà"],
                ["Công nghệ thông tin"],
                null,
                null,
                "en")
            .Should().BeFalse();
    }

    [Fact]
    public void KoreanLanguageLearningQuery_MatchesIntegratedKoreanEvenWhenBookMetadataLanguageIsEnglish()
    {
        const string query = "Tôi muốn tìm sách về ngôn ngữ Hàn";
        var intent = SearchTopicGuard.Parse(query);

        intent.Language.Should().Be("korean");
        intent.WantsLanguageLearning.Should().BeTrue();
        intent.NeedsClarification.Should().BeFalse();
        SearchTopicGuard.Allows(
                query,
                "Integrated Korean: Beginning 1 (2nd Edition)",
                "Integrated Korean Beginning 1 textbook.",
                ["Young-Mee Cho"],
                ["Ngoại ngữ"],
                null,
                null,
                "en")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "English Grammar in Use",
                "English grammar textbook.",
                ["Raymond Murphy"],
                ["Ngoại ngữ"],
                null,
                null,
                "en")
            .Should().BeFalse();
    }

    [Fact]
    public void BookSearchIntent_DoesNotTreatBorrowingPolicyQuestionsAsBookSearches()
    {
        SearchTopicGuard.IsBookSearch("Thời hạn mượn sách là bao lâu?").Should().BeFalse();
        SearchTopicGuard.IsBookSearch("What is the loan policy for books?").Should().BeFalse();
        SearchTopicGuard.IsBookSearch("Bây giờ tôi muốn học về ngôn ngữ Anh.").Should().BeTrue();
    }

    [Fact]
    public void BookSearchIntent_KeepsNamedBooksWhenUserWantsToBorrowOrReserveThem()
    {
        SearchTopicGuard.IsBookSearch("Tôi muốn mượn sách Clean Code").Should().BeTrue();
        SearchTopicGuard.IsPolicyQuestion("Tôi muốn mượn sách Clean Code").Should().BeFalse();
        SearchTopicGuard.IsBookSearch("Đặt trước cuốn Python cơ bản").Should().BeTrue();
        SearchTopicGuard.IsBookSearch("Tôi được mượn tối đa bao nhiêu cuốn?").Should().BeFalse();
    }

    [Fact]
    public void ForeignLanguageCategory_IsNotAVagueLanguageQuestion()
    {
        SearchTopicGuard.Parse("sách liên quan đến ngoại ngữ").NeedsClarification.Should().BeFalse();
        SearchTopicGuard.Allows(
                "sách liên quan đến ngoại ngữ",
                "English Grammar in Use (Advanced Edition)",
                "Giáo trình ngữ pháp tiếng Anh",
                ["Raymond Murphy"],
                ["Ngoại ngữ"],
                "9780521189064",
                "BK000007",
                "en")
            .Should().BeTrue();
    }

    [Fact]
    public void CompoundQuery_AllowsEachClauseSeparately()
    {
        const string query = "kiểm dùm tôi sách Nguyễn Nhật Ánh và sách liên quan đến ngoại ngữ";
        SearchTopicGuard.SplitIntents(query).Should().HaveCount(2);
        SearchTopicGuard.Allows(
                query,
                "Tôi thấy hoa vàng trên cỏ xanh",
                "Tiểu thuyết nổi tiếng của Nguyễn Nhật Ánh.",
                ["Nguyễn Nhật Ánh"],
                ["Văn học"],
                "9786041004429",
                "BK000003",
                "vi")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "English Grammar in Use (Advanced Edition)",
                "Giáo trình ngữ pháp tiếng Anh",
                ["Raymond Murphy"],
                ["Ngoại ngữ"],
                "9780521189064",
                "BK000007",
                "en")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "Python nâng cao",
                "Python nâng cao",
                ["Bùi Việt Hà"],
                ["CNTT & Phần mềm"],
                "1234567890",
                "BK000011",
                "en")
            .Should().BeFalse();
    }

    [Fact]
    public void DiscreteMathIntent_RejectsProgrammingAndEnglishGrammar()
    {
        const string query = "Tìm tài liệu toán học tăng tư duy logic và toán học dùng cho sinh viên ngành IT.";
        SearchTopicGuard.Parse(query).Domain.Should().Be("math");
        SearchTopicGuard.Allows(
                query,
                "Toán học rời rạc ứng dụng trong Công nghệ thông tin",
                "Nền tảng logic mệnh đề, đồ thị và thuật toán tổ hợp cho kỹ sư phần mềm.",
                ["Kenneth H. Rosen"],
                ["Khoa học tự nhiên"],
                "9780073383095",
                "BK000009",
                "vi")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "English Grammar in Use (Advanced Edition)",
                "Giáo trình ngữ pháp tiếng Anh toàn diện cho sinh viên và người đi làm.",
                ["Raymond Murphy"],
                ["Ngoại ngữ"],
                "9780521189064",
                "BK000007",
                "en")
            .Should().BeFalse();
        SearchTopicGuard.Allows(
                query,
                "Clean Code: A Handbook of Agile Software Craftsmanship",
                "A guide to writing clean, maintainable code.",
                ["Robert C. Martin"],
                ["Công nghệ thông tin"],
                "9780132350884",
                null,
                "en")
            .Should().BeFalse();
    }

    [Fact]
    public void LiteratureCategory_FindsVietnameseFiction()
    {
        const string query = "Kiểm đếm tôi về sách văn học";
        SearchTopicGuard.Parse(query).Topics.Should().Contain("literature");
        SearchTopicGuard.Allows(
                query,
                "Tôi thấy hoa vàng trên cỏ xanh",
                "Tiểu thuyết nổi tiếng của Nguyễn Nhật Ánh.",
                ["Nguyễn Nhật Ánh"],
                ["Văn học"],
                "9786041004429",
                "BK000003",
                "vi")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "Python nâng cao",
                "Python cho kỹ sư",
                ["Bùi Việt Hà"],
                ["CNTT & Phần mềm"],
                "1234567890",
                "BK000011",
                "en")
            .Should().BeFalse();
    }

    [Fact]
    public void CompoundPythonAndCleanCode_DoesNotForcePythonOnEveryHit()
    {
        const string query = "Python nâng cao và Clean Code";
        SearchTopicGuard.Allows(query, "Python nâng cao", "Python nâng cao", ["Bùi Việt Hà"], ["CNTT & Phần mềm"], "1234567890", null, "en")
            .Should().BeTrue();
        SearchTopicGuard.Allows(
                query,
                "Clean Code: A Handbook of Agile Software Craftsmanship",
                "A guide to writing clean, maintainable code.",
                ["Robert C. Martin"],
                ["Công nghệ thông tin"],
                "9780132350884",
                null,
                "en")
            .Should().BeTrue();
    }

    [Fact]
    public void BorrowingCostQuestion_OnlyMatchesBorrowingCostPolicy()
    {
        const string query = "Hiện tại mượn sách có tốn chi phí gì không";

        SearchTopicGuard.IsPolicyQuestion(query).Should().BeTrue();
        SearchTopicGuard.RelevantPolicyTypes(query).Should().ContainSingle().Which.Should().Be("BorrowDuration");
        SearchTopicGuard.MatchesPolicyType(query, "Nhóm: BorrowLimit\nMô tả: Được mượn tối đa năm cuốn")
            .Should().BeFalse();
        SearchTopicGuard.MatchesPolicyType(query, "Nhóm: BorrowDuration\nMô tả: Sinh viên không mất phí mượn sách")
            .Should().BeTrue();
    }

    [Theory]
    [InlineData("Nếu sách hư hỏng thì sao", "FineFee")]
    [InlineData("Tôi làm mất sách thì bị gì", "Compensation")]
    [InlineData("Làm sao để tôi trả sách", "ReturnRule")]
    [InlineData("Mượn sách có tốn phí không", "BorrowDuration")]
    [InlineData("Gia hạn sách có mất phí không", "Renewal")]
    public void PolicyQuestions_AreClassifiedByTheRequestedSubject(string query, string expectedPolicyType)
    {
        SearchTopicGuard.IsPolicyQuestion(query).Should().BeTrue();
        SearchTopicGuard.IsBookSearch(query).Should().BeFalse();
        SearchTopicGuard.RelevantPolicyTypes(query).Should().Contain(expectedPolicyType);
    }

    [Theory]
    [InlineData("Nếu sách hư hỏng thì sao")]
    [InlineData("Còn nếu bị mất thì sao")]
    [InlineData("Tôi phải làm gì nếu trễ hạn")]
    public void PolicyFollowUps_AreMarkedForContextResolution(string query)
    {
        SearchTopicGuard.IsPolicyFollowUp(query).Should().BeTrue();
        SearchTopicGuard.IsFollowUpQuestion(query).Should().BeTrue();
    }

    [Theory]
    [InlineData("Tôi muốn tìm sách công nghệ thông tin")]
    [InlineData("Tìm sách tiếng Nhật chuyên ngành công nghệ thông tin.")]
    [InlineData("Tôi muốn tìm tài liệu về mạch điện và phần mềm.")]
    public void CatalogQueriesContainingCommonSubstrings_AreNotPolicyFollowUps(string query)
    {
        SearchTopicGuard.IsPolicyFollowUp(query).Should().BeFalse();
        SearchTopicGuard.IsPolicyQuestion(query).Should().BeFalse();
    }
}
