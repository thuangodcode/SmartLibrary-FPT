using AutoMapper;
using SmartLibrary.Application.Features.Books.DTOs;
using SmartLibrary.Domain.Entities;
using SmartLibrary.Domain.Enums;

namespace SmartLibrary.Application.Mapping;

/// <summary>
/// AutoMapper profile for mapping between entities and DTOs.
/// </summary>
public class MappingProfile : Profile
{
    public MappingProfile()
    {
        // Book mappings
        CreateMap<Book, BookDto>()
            .ForMember(dest => dest.AuthorNames, opt => opt.MapFrom(src => src.Authors.Select(a => a.Name).ToList()))
            .ForMember(dest => dest.CategoryNames, opt => opt.MapFrom(src => src.Categories.Select(c => c.Name).ToList()))
            .ForMember(dest => dest.CategoryIds, opt => opt.MapFrom(src => src.Categories.Select(c => c.Id).ToList()))
            .ForMember(dest => dest.CopyLocations, opt => opt.MapFrom(src => src.Copies
                .Where(copy => !copy.IsDeleted
                    && copy.IsAvailable
                    && copy.Condition != BookCondition.Damaged
                    && copy.Condition != BookCondition.Lost
                    && copy.Location != null
                    && copy.Location != "")
                .Select(copy => copy.Location!)
                .Distinct()
                .OrderBy(location => location)
                .ToList()));

        CreateMap<CreateBookRequest, Book>();
        CreateMap<UpdateBookRequest, Book>()
            .ForMember(destination => destination.Price, options => options.Condition(source => source.Price.HasValue));
    }
}
